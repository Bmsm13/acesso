#!/usr/bin/env python3
"""Painel local de manutencao: clientes (Tailscale + SSH), ferramentas e configuracoes.

Uso:  bmsm-kit   (ou python3 painel/painel.py)  ->  http://127.0.0.1:8790

- Clientes: PCs com tag:cliente no Tailscale deste PC. A ficha (apelido, usuario,
  telefone, senha do Windows, notas, historico) fica so neste PC, em ~/.local/share/bmsm-kit/clientes.json:
  o repo e publico e dado de cliente nao entra nele.
- Menu do kit (../menu.json) e scripts proprios (../scripts/), ver kitmenu.py. Cada mudanca
  vira commit + push no main, porque o kit le a lista do GitHub.
So escuta em 127.0.0.1. Biblioteca padrao, sem dependencias.
"""
import datetime as dt
import os
import sys
import time
import urllib.error
import json
import re
import shutil
import subprocess
import threading
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ia  # noqa: E402  (painel/ia.py)
import kitmenu  # noqa: E402  (painel/kitmenu.py)

WINDOWS = os.name == "nt"
if WINDOWS:
    import msvcrt
else:
    import fcntl
SEM_JANELA = subprocess.CREATE_NO_WINDOW if WINDOWS else 0   # comando de fundo nao pisca console na tela

PORTA = 8790
AQUI = Path(__file__).resolve().parent
REPO = AQUI.parent
WEB = AQUI / "app" / "dist"   # gerado pelo Vite (pnpm build em painel/app)
DADOS = Path.home() / ".local/share/bmsm-kit"
FICHAS = DADOS / "clientes.json"
SSH_CONFIG = Path.home() / ".ssh/config"
CHAVE_PUB = Path.home() / ".ssh/id_ed25519.pub"
AVISO_ENV = DADOS / "aviso.env"            # PAINEL_TOKEN=... para ler o que o acesso.ps1 mandou ao bmsm.uk/aviso
AVISO_URL = "https://bmsm.uk/aviso"
REPO_GH = "Bmsm13/acesso"
TS_CHAVE = DADOS / "tailscale.env"          # TS_API_KEY=tskey-api-... (600, fora do repo)
TRAVA_PENDENTES = DADOS / "pendentes.lock"
URL_REMOVER = "https://raw.githubusercontent.com/Bmsm13/acesso/main/remover.ps1"
TRAVA = threading.Lock()
UA_PS = "Mozilla/5.0 (Windows NT; Windows NT 10.0; pt-BR) WindowsPowerShell/5.1.26100"  # o mesmo que o irm manda



def rodar(*cmd, timeout=15):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=timeout, creationflags=SEM_JANELA)
        return r.returncode, r.stdout, r.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, "", str(e)


def achar_programa(nome, *caminhos):
    """O programa no PATH ou, no Windows, nas pastas de instalacao de costume."""
    achado = shutil.which(nome)
    if achado or not WINDOWS:
        return achado
    for var in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        for c in caminhos:
            p = Path(os.environ.get(var) or "C:/nao-existe") / c
            if p.is_file():
                return str(p)
    return None


def abrir_terminal(titulo, cmd):
    """Abre cmd numa janela de terminal: kitty no Linux, PowerShell no Windows."""
    if not WINDOWS:
        if not shutil.which("kitty"):
            raise ValueError("kitty nao encontrado.")
        subprocess.Popen(["kitty", "--title", titulo, *cmd],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return
    import base64
    aspas = lambda s: "'" + re.sub("(['\u2018\u2019\u201a\u201b])", r"\1\1", s) + "'"
    # se o comando falhar, a janela espera: senao ela some antes de dar para ler o erro
    ps = (f"$Host.UI.RawUI.WindowTitle = {aspas(titulo)}\n& {' '.join(aspas(c) for c in cmd)}\n"
          "if ($LASTEXITCODE) { Read-Host 'Terminou com erro. Enter fecha' }")
    subprocess.Popen(["powershell.exe", "-NoLogo", "-NoProfile", "-EncodedCommand",
                      base64.b64encode(ps.encode("utf-16-le")).decode()],
                     creationflags=subprocess.CREATE_NEW_CONSOLE)


def agora():
    return dt.datetime.now().strftime("%d/%m/%Y %H:%M")


# ------------------------------------------------------------------ clientes

def ler_fichas():
    try:
        return json.loads(FICHAS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def gravar_fichas(f):
    DADOS.mkdir(parents=True, exist_ok=True)
    tmp = FICHAS.with_suffix(".tmp")
    tmp.write_text(json.dumps(f, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.chmod(0o600)
    tmp.replace(FICHAS)


def usuarios_ssh_config():
    """Host -> User do ~/.ssh/config, para preencher o usuario de quem ja foi cadastrado la."""
    out, host = {}, None
    try:
        linhas = SSH_CONFIG.read_text(encoding="utf-8").splitlines()
    except OSError:
        return out
    for l in linhas:
        m = re.match(r"\s*(Host|User)\s+(\S+)", l, re.I)
        if not m:
            continue
        if m.group(1).lower() == "host":
            host = m.group(2).lower()
        elif host:
            out[host] = m.group(2)
    return out


MENU = kitmenu.Menu(REPO)


_aviso = {"quando": 0.0, "dados": {}, "erro": ""}


def do_aviso():
    """ip -> {usuario, pc, info, quando}: o ultimo 'pronto' de cada PC, guardado pelo worker do bmsm.uk/aviso.
    Cache de 60 s; sem token ou sem rede devolve o que tinha."""
    if time.time() - _aviso["quando"] < 15:
        return {p["ip"]: p for p in _aviso["dados"] if p.get("tipo", "pronto") == "pronto" and p.get("ip")}
    _aviso["quando"] = time.time()
    try:
        token = next(l.split("=", 1)[1].strip() for l in AVISO_ENV.read_text().splitlines() if l.startswith("PAINEL_TOKEN="))
        req = urllib.request.Request(AVISO_URL, headers={"Authorization": f"Bearer {token}", "User-Agent": "bmsm-kit"})
        with urllib.request.urlopen(req, timeout=10) as r:
            _aviso["dados"] = json.loads(r.read())
        _aviso["erro"] = ""
    except Exception as e:
        _aviso["erro"] = str(e) or e.__class__.__name__
    return {p["ip"]: p for p in _aviso["dados"] if p.get("tipo", "pronto") == "pronto" and p.get("ip")}


def chave_rel(p):
    return p.get("chave") or f"rel:{p['pc']}:{p['quando']}"


def relatorios():
    """Relatorios do diagnostico do kit (sem o texto, para a lista)."""
    do_aviso()
    return sorted(({k: v for k, v in p.items() if k != "texto"} | {"tamanho": len(p.get("texto", "")), "chave": chave_rel(p)}
                   for p in _aviso["dados"] if p.get("tipo") == "relatorio"), key=lambda p: p["quando"], reverse=True)


def apagar_aviso(chave):
    token = next(l.split("=", 1)[1].strip() for l in AVISO_ENV.read_text().splitlines() if l.startswith("PAINEL_TOKEN="))
    # a chave vai no corpo: a rota do worker nao casa com ?query (Cloudflare responde 522)
    req = urllib.request.Request(AVISO_URL, method="DELETE", data=json.dumps({"chave": chave}).encode(),
                                 headers={"Authorization": f"Bearer {token}", "User-Agent": "bmsm-kit", "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=10).read()
    _aviso["quando"] = 0.0   # proxima leitura busca de novo


def pedidos():
    """Pedidos de acesso ainda nao aprovados (o acesso.ps1 espera ate 15 min pela aprovacao)."""
    do_aviso()
    agora_ = dt.datetime.now(dt.timezone.utc)
    out = []
    for p in _aviso["dados"]:
        if p.get("tipo") != "login":
            continue
        idade = (agora_ - dt.datetime.fromisoformat(p["quando"].replace("Z", "+00:00"))).total_seconds()
        if idade < 30 * 60:
            out.append({**p, "minutos": int(idade // 60), "expirado": idade > 15 * 60})
    return sorted(out, key=lambda p: p["quando"], reverse=True)


def clientes():
    cod, out, err = rodar("tailscale", "status", "--json")
    if cod != 0:
        raise RuntimeError(f"tailscale status falhou: {err.strip() or out.strip()}")
    st = json.loads(out)
    fichas, doconfig, aviso = ler_fichas(), usuarios_ssh_config(), do_aviso()
    lista = []
    for p in (st.get("Peer") or {}).values():
        if "tag:cliente" not in (p.get("Tags") or []):
            continue
        host = p.get("HostName", "")
        f = fichas.get(p["ID"], {})
        visto = p.get("LastSeen", "")
        ip = (p.get("TailscaleIPs") or [""])[0]
        av = aviso.get(ip, {})
        lista.append({
            "id": p["ID"],
            "host": host,
            "dns": (p.get("DNSName") or "").rstrip("."),
            "ip": (p.get("TailscaleIPs") or [""])[0],
            "os": p.get("OS", ""),
            "online": bool(p.get("Online")),
            "visto": "" if visto.startswith("0001") else visto,
            "apelido": f.get("apelido", ""),
            # ordem: o que voce escreveu na ficha > ~/.ssh/config > o que o acesso.ps1 mandou
            "usuario": f.get("usuario") or doconfig.get(host.lower(), "") or av.get("usuario", ""),
            "usuario_origem": "ficha" if f.get("usuario") else "ssh config" if doconfig.get(host.lower()) else "acesso.ps1" if av.get("usuario") else "",
            "info": av.get("info", {}),
            "info_quando": av.get("quando", ""),
            "telefone": f.get("telefone", ""),
            "senha": f.get("senha", ""),   # senha do Windows (tela bloqueada); so neste PC, arquivo 600
            "notas": f.get("notas", ""),
            "historico": f.get("historico", []),
            "oculto": bool(f.get("oculto")),
            "remocao": f.get("remocao"),
        })
    lista.sort(key=lambda c: (not c["online"], (c["apelido"] or c["host"]).lower()))
    return lista


def achar_cliente(cid):
    for c in clientes():
        if c["id"] == cid:
            return c
    raise LookupError("cliente nao encontrado no Tailscale")


def pode_conectar(c):
    if not c["usuario"]:
        raise ValueError("Preencha o usuario do Windows na ficha antes.")
    if not c["online"]:
        raise ValueError("O PC esta offline.")


def registrar_hostkey(c):
    # registra a identidade que o proprio PC mandou (acesso.ps1): o SSH nao pergunta e continua
    # avisando se um dia ela mudar. Sem a identidade, aceita na primeira vez (accept-new).
    hk = do_aviso().get(c["ip"], {}).get("hostkey", "")
    kh = Path.home() / ".ssh/known_hosts"
    if hk:
        cod, out, _ = rodar("ssh-keygen", "-F", c["ip"], "-f", str(kh))
        if hk.split()[1] not in out:
            if out.strip():   # identidade antiga desse IP (PC reinstalado ou IP reaproveitado): troca pela nova
                rodar("ssh-keygen", "-R", c["ip"], "-f", str(kh))
            with open(kh, "a", encoding="utf-8", newline="\n") as f:
                f.write(f"{c['ip']} {hk}\n")


def abrir_arquivos(c):
    """Arquivos do PC do cliente pelo SFTP do proprio SSH (mesma chave, nada a instalar la).
    Linux: Thunar. Windows: sftp no terminal (get baixa, put envia)."""
    pode_conectar(c)
    registrar_hostkey(c)
    url = f"sftp://{c['usuario']}@{c['ip']}/C:/Users/{c['usuario']}"
    if WINDOWS:
        abrir_terminal(f"Arquivos {c['apelido'] or c['host']}",
                       ["sftp", "-o", "StrictHostKeyChecking=accept-new", f"{c['usuario']}@{c['ip']}"])
        return url
    subprocess.Popen(["thunar", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    return url


# Roda no PC do cliente, dentro da conexao SSH (nao aparece na tela de quem usa o PC). Usa as funcoes do
# proprio kit (KIT_SO_FUNCOES): acha o Pi, instala se faltar (Node portatil + npm), poe o modelo gratis e abre.
PI_REMOTO = r"""
$env:KIT_SO_FUNCOES = '1'; $env:KIT_TESTE = '1'
try { Invoke-Expression (Invoke-RestMethod 'https://bmsm.uk/s/kit.ps1' -UseBasicParsing) } catch { Write-Host "Nao consegui baixar o kit: $_"; Read-Host 'Enter para sair'; exit }
$pi = AchaPi
if (-not $pi) {
    Write-Host 'O Pi nao esta neste PC: instalando (Node.js + Pi), sem aparecer na tela do cliente...' -ForegroundColor Cyan
    if (PiInstalar) { $pi = AchaPi }
}
if (-not $pi) { Write-Host 'Nao consegui instalar o Pi.' -ForegroundColor Red; Read-Host 'Enter para sair'; exit }
PiConfig | Out-Null
$env:PI_OFFLINE = '1'
Set-Location $env:USERPROFILE
Write-Host "Pi no PC $env:COMPUTERNAME (usuario $env:USERNAME). Ctrl+C duas vezes sai." -ForegroundColor Green
& $pi
"""


def abrir_pi(c):
    pode_conectar(c)
    registrar_hostkey(c)
    import base64
    enc = base64.b64encode(PI_REMOTO.encode("utf-16-le")).decode()
    nome = c["apelido"] or c["host"]
    abrir_terminal(f"Pi em {nome}", ["ssh", "-t", "-o", "StrictHostKeyChecking=accept-new", f"{c['usuario']}@{c['ip']}",
                                     f"powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand {enc}"])


# Tela remota: pelo SSH (sem aparecer nada na tela do cliente) instala o RustDesk se faltar, configura
# (IP direto so pelo Tailscale, senha sem aceitar) e poe uma senha NOVA a cada conexao; depois abre o
# RustDesk daqui direto no IP do Tailscale. A senha nao passa por servidor nenhum e nao fica guardada.
TELA_REMOTO = r"""
$env:KIT_SO_FUNCOES = '1'; $env:KIT_TESTE = '1'
$ProgressPreference = 'SilentlyContinue'
$adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $adm) { 'TELA-ERRO: o usuario do SSH nao e administrador (precisa para instalar e trocar a senha)'; exit }
'TELA-FASE: carregando o kit no PC'
try { Invoke-Expression (Invoke-RestMethod 'https://bmsm.uk/s/kit.ps1' -UseBasicParsing) } catch { "TELA-ERRO: nao baixei o kit: $_"; exit }
$novo = -not (TelaInstalada)
if ($novo) {
    'TELA-FASE: RustDesk nao esta no PC: baixando e instalando (1 a 2 min, sem aparecer na tela dele)'
    if (-not (TelaInstalar)) { 'TELA-ERRO: o RustDesk nao instalou'; exit }; 'TELA-INSTALOU'
}
elseif (-not (Get-ItemProperty $RD_MARCA -EA 0).RustDesk) {
    New-Item -Path $RD_MARCA -Force | Out-Null
    New-ItemProperty -Path $RD_MARCA -Name RustDesk -Value 'ja-existia' -PropertyType String -Force | Out-Null
    'TELA-JA-EXISTIA'
}
'TELA-FASE: ligando o servico do RustDesk'
TelaServico
if ((RdRodar '--option', 'direct-server') -ne 'Y' -or (RdRodar '--option', 'approve-mode') -ne 'password') {
    'TELA-FASE: configurando (IP direto so pelo Tailscale, senha sem aceitar)'
    if (-not (TelaConfigurar)) { 'TELA-ERRO: nao consegui configurar o RustDesk'; exit }
}
'TELA-FASE: pondo uma senha nova'
TelaSenha '__SENHA__'
'TELA-FASE: esperando a porta 21118 abrir'
for ($i = 0; $i -lt 15 -and -not (TelaPorta); $i++) { Start-Sleep 2 }
if (TelaPorta) { 'TELA-PORTA-OK' } else { 'TELA-PORTA-FECHADA' }
"""


TELA_JOBS = {}   # id do cliente -> {"fase", "fim", "erro", "msg"}


def tela_iniciar(c):
    pode_conectar(c)
    rd = achar_programa("rustdesk", "RustDesk/rustdesk.exe")
    if not rd:
        raise ValueError("RustDesk nao esta instalado neste PC (o bmsm).")
    j = TELA_JOBS.get(c["id"])
    if j and not j["fim"]:
        return j
    registrar_hostkey(c)
    j = TELA_JOBS[c["id"]] = {"fase": "conectando pelo SSH", "fim": False, "erro": "", "msg": "", "inicio": time.time()}
    threading.Thread(target=tela_trabalho, args=(c, rd, j), daemon=True).start()
    return j


def tela_trabalho(c, rd, j):
    import base64
    import secrets
    import string
    senha = "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(20))
    enc = base64.b64encode(TELA_REMOTO.replace("__SENHA__", senha).encode("utf-16-le")).decode()
    linhas, resto = [], []
    try:
        p = subprocess.Popen(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15",
                              f"{c['usuario']}@{c['ip']}", f"powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand {enc}"],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True,
                             encoding="utf-8", errors="replace", creationflags=SEM_JANELA)
        relogio = threading.Timer(420, p.kill)
        relogio.start()
        for l in p.stdout:
            l = l.strip()
            if l.startswith("TELA-FASE:"):
                j["fase"] = l.split(":", 1)[1].strip()
            elif l.startswith("TELA-"):
                linhas.append(l)
            elif l:
                resto.append(l)
        p.wait()
        relogio.cancel()
        erro = next((l for l in linhas if l.startswith(("TELA-ERRO", "TELA-SENHA-ERRO"))), None)
        if erro or "TELA-SENHA-OK" not in linhas:
            raise ValueError(erro or ("passou de 7 min" if p.returncode and p.returncode < 0 else
                                      f"o SSH nao respondeu como esperado: {' | '.join(resto[-3:])[-300:]}"))
        j["fase"] = "abrindo o RustDesk aqui"
        subprocess.Popen([rd, "--connect", c["ip"], "--password", senha],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        partes = []
        if "TELA-INSTALOU" in linhas:
            partes.append("RustDesk instalado no PC (em segundo plano)")
        if "TELA-JA-EXISTIA" in linhas:
            partes.append("o RustDesk ja existia no PC e foi reconfigurado para o kit")
        if "TELA-PORTA-FECHADA" in linhas:
            partes.append("a porta 21118 ainda nao abriu: se nao conectar, tente de novo em 1 min")
        anotar(c["id"], "tela remota (RustDesk)" + (": " + "; ".join(partes) if partes else ""))
        j["msg"] = "Tela abrindo no RustDesk" + (" — " + "; ".join(partes) if partes else ".")
    except Exception as e:
        j["erro"] = f"tela: {e}"
    finally:
        j["fim"] = True


def abrir_ssh(c):
    pode_conectar(c)
    nome = c["apelido"] or c["host"]
    registrar_hostkey(c)
    abrir_terminal(f"SSH {nome}", ["ssh", "-o", "StrictHostKeyChecking=accept-new", f"{c['usuario']}@{c['ip']}"])


def mexer_ficha(cid, func):
    """Le, altera e grava a ficha de um cliente sob a trava."""
    with TRAVA:
        fichas = ler_fichas()
        f = fichas.setdefault(cid, {})
        func(f)
        gravar_fichas(fichas)
        return f


def anotar(cid, texto):
    mexer_ficha(cid, lambda f: f.setdefault("historico", []).insert(0, {"quando": agora(), "texto": texto}))


# ------------------------------------------------------------------ tailscale api

def chave_ts():
    try:
        for l in TS_CHAVE.read_text().splitlines():
            if l.startswith("TS_API_KEY="):
                return l.split("=", 1)[1].strip()
    except OSError:
        pass
    return ""


def gravar_chave_ts(chave):
    chave = chave.strip()
    if not re.match(r"^tskey-api-[A-Za-z0-9-]+$", chave):
        raise ValueError("Isso nao parece uma chave de API do Tailscale (comeca com tskey-api-).")
    DADOS.mkdir(parents=True, exist_ok=True)
    tmp = TS_CHAVE.with_suffix(".tmp")
    tmp.write_text(f"TS_API_KEY={chave}\n")
    tmp.chmod(0o600)
    tmp.replace(TS_CHAVE)


def ts_api(metodo, caminho):
    chave = chave_ts()
    if not chave:
        raise ValueError("Falta a chave da API do Tailscale (Configuracoes).")
    req = urllib.request.Request(f"https://api.tailscale.com/api/v2/{caminho}", method=metodo,
                                 headers={"Authorization": f"Bearer {chave}"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            corpo = r.read().decode()
            return json.loads(corpo) if corpo.strip() else {}
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"API do Tailscale respondeu {e.code}: {e.read().decode()[:200]}")


def tirar_do_tailscale(cid):
    ts_api("DELETE", f"device/{cid}")


# ------------------------------------------------------------------ remocao
# Niveis: "ocultar" (so some do painel), "tailscale" (sai da rede), "completo" (desfaz o acesso.ps1
# no PC pelo SSH e depois tira da rede). Completo com o PC offline fica pendente e roda quando
# ele voltar: pela thread do painel e pelo timer bmsm-kit-pendentes (painel.py --pendentes).

def estado_remocao(cid, estado, msg=""):
    def f(ficha):
        ficha["remocao"] = {**(ficha.get("remocao") or {}), "estado": estado, "msg": msg, "quando": agora()}
    mexer_ficha(cid, f)


def remocao_completa(c):
    """Roda com o PC online. Bloqueia ate o fim (minutos): chamar numa thread."""
    cid = c["id"]
    estado_remocao(cid, "executando", "desfazendo o acesso no PC pelo SSH")
    if not c["usuario"]:
        estado_remocao(cid, "erro", "sem usuario do Windows na ficha")
        return
    cod, out, err = rodar("ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "StrictHostKeyChecking=accept-new",
                          f"{c['usuario']}@{c['ip']}", f"irm {URL_REMOVER} | iex", timeout=120)
    if "REMOCAO-AGENDADA" not in out:
        estado_remocao(cid, "erro", f"o SSH nao rodou a remocao: {(err or out).strip()[:200]}")
        return
    anotar(cid, "Acesso desfeito no PC (chave, SSH e Tailscale)")
    # a limpeza roda no Windows e derruba o Tailscale; espera ele sumir (ate 5 min)
    for _ in range(60):
        time.sleep(5)
        try:
            if not achar_cliente(cid)["online"]:
                break
        except LookupError:
            break
    try:
        tirar_do_tailscale(cid)
        anotar(cid, "Tirado da rede Tailscale")
        estado_remocao(cid, "feito", "acesso desfeito e PC fora do Tailscale")
    except Exception as e:
        estado_remocao(cid, "feito", f"acesso desfeito no PC; falta tirar do Tailscale: {e}")


def remover(cid, nivel):
    c = achar_cliente(cid)
    if nivel == "ocultar":
        mexer_ficha(cid, lambda f: f.update(oculto=True))
        return "Escondido do painel. O acesso continua."
    if nivel == "tailscale":
        tirar_do_tailscale(cid)
        anotar(cid, "Tirado da rede Tailscale")
        estado_remocao(cid, "feito", "fora do Tailscale; chave e SSH continuam no PC")
        return "Tirado do Tailscale. Ninguem de fora alcanca mais o PC."
    if nivel == "completo":
        if not c["usuario"]:
            raise ValueError("Preencha o usuario do Windows na ficha antes.")
        if not chave_ts():
            raise ValueError("Falta a chave da API do Tailscale (Configuracoes).")
        if c["online"]:
            threading.Thread(target=remocao_completa, args=(c,), daemon=True).start()
            return "Remocao iniciada. Acompanhe o estado na ficha."
        estado_remocao(cid, "pendente", "roda sozinha quando o PC ficar online")
        anotar(cid, "Remocao completa agendada (PC offline)")
        return "PC offline: a remocao fica pendente e roda quando ele voltar."
    raise ValueError("nivel desconhecido")


def processar_pendentes():
    """Roda as remocoes pendentes dos PCs que estao online. Uma execucao por vez (trava em arquivo)."""
    DADOS.mkdir(parents=True, exist_ok=True)
    with open(TRAVA_PENDENTES, "w") as trava:
        try:
            if WINDOWS:
                msvcrt.locking(trava.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                fcntl.flock(trava, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return
        pend = {cid for cid, f in ler_fichas().items() if (f.get("remocao") or {}).get("estado") == "pendente"}
        if not pend:
            return
        for c in clientes():
            if c["id"] in pend and c["online"]:
                remocao_completa(c)


def vigia_pendentes():
    while True:
        try:
            processar_pendentes()
        except Exception:
            pass
        time.sleep(60)


# ------------------------------------------------------------------ terceiros

def publicar_git(caminhos, mensagem):
    """git add + commit + push no main (o kit le do GitHub). Devolve a mensagem para a tela."""
    rodar("git", "-C", str(REPO), "add", "-A", "--", *caminhos)
    cod, out, err = rodar("git", "-C", str(REPO), "commit", "-m", mensagem, "--", *caminhos)
    if cod != 0 and "nothing to commit" not in out + err and "nada a submeter" not in out + err:
        raise RuntimeError(f"commit falhou: {err.strip() or out.strip()}")
    cod, _, err = rodar("git", "-C", str(REPO), "push", "-q", "origin", "main", timeout=60)
    if cod != 0:
        return f"Gravado e commitado, mas o push falhou: {err.strip()}"
    return "Publicado. Chega ao kit em ate 5 minutos."


def baixar(url, limite=400_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA_PS})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read(limite).decode("utf-8", "replace")


def extrair_url(texto):
    """Acha o link no que foi colado. Aceita sem https:// (github.com/x/y, irm bmsm.uk/s/kit.ps1 | iex)."""
    m = re.search(r"https?://[^\s\"'|)]+", texto or "")
    if m:
        return m.group(0)
    for parte in re.split(r"[\s\"'|()]+", texto or ""):
        if re.match(r"^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/\S*)?$", parte, re.I) and not re.match(r"^[\w.-]+\.(ps1|cmd|bat|exe)$", parte, re.I):
            return "https://" + parte
    return None


def gh_api(caminho, cru=False):
    """GitHub API pelo gh (logado: 5000 pedidos/h); sem gh, direto (60/h)."""
    if shutil.which("gh"):
        cmd = ["gh", "api", caminho] + (["-H", "Accept: application/vnd.github.raw"] if cru else [])
        cod, out, _ = rodar(*cmd, timeout=20)
        if cod == 0:
            return out if cru else json.loads(out)
    req = urllib.request.Request(f"https://api.github.com/{caminho}",
                                 headers={"Accept": "application/vnd.github.raw" if cru else "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        t = r.read().decode("utf-8", "replace")
    return t if cru else json.loads(t)


# o link que vem depois do irm/iwr, com ou sem https:// (ex.: "iwr script.sophia.team -useb | iex")
CMD_IRM = re.compile(r"(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\s+(?:-Uri\s+)?[\"'(]*((?:https?://)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s\"'|)`<>]*)?)", re.I)


def resolver(texto):
    """Do que foi colado (link do GitHub, link do script ou o irm inteiro) tira o link do script, um nome e uma descricao."""
    url = extrair_url(texto)
    if not url:
        raise ValueError("Nao achei um link.")
    m = re.match(r"https?://(?:www\.)?github\.com/([^/\s]+)/([^/\s#?]+)(?:/(?:blob|raw)/([^/]+)/(\S+))?", url)
    if not m:
        partes = [p for p in re.sub(r"^https?://", "", url).split("?")[0].split("/") if p]
        nome = partes[0] if len(partes) == 1 else f"{partes[-1]} ({partes[0]})"
        return {"url": url, "nome": nome, "desc": "", "origem": ""}

    dono, repo = m.group(1), m.group(2).removesuffix(".git")
    try:
        info = gh_api(f"repos/{dono}/{repo}")
    except Exception:
        raise ValueError(f"Repositorio {dono}/{repo} nao encontrado no GitHub.")
    nome, desc = f"{info.get('name', repo)} ({dono})", re.sub(r"\s+\S*$", "", (info.get("description") or "")[:100]) if len(info.get("description") or "") > 100 else (info.get("description") or "")
    if m.group(3):  # link de um arquivo: vira o link cru
        return {"url": f"https://raw.githubusercontent.com/{dono}/{repo}/{m.group(3)}/{m.group(4)}",
                "nome": nome, "desc": desc, "origem": "arquivo do repositorio"}
    # link do repositorio: o comando costuma estar no README
    try:
        readme = gh_api(f"repos/{dono}/{repo}/readme", cru=True)
    except Exception:
        readme = ""
    # todos os comandos irm/iwr do README, na ordem, com a linha onde aparecem (o README pode ter mais de um)
    opcoes, vistos = [], set()
    for linha in readme.splitlines():
        for achado in CMD_IRM.findall(linha):
            achado = achado.rstrip(".,;")
            if not achado.startswith("http"):
                achado = "https://" + achado
            if ("github.com" in achado and "raw" not in achado) or achado in vistos:
                continue
            vistos.add(achado)
            opcoes.append({"url": achado, "linha": re.sub(r"\s+", " ", linha.strip(" `>*-"))[:160]})
    if opcoes:
        return {"url": opcoes[0]["url"], "nome": nome, "desc": desc,
                "origem": "comando irm do README" + (f" (1 de {len(opcoes)})" if len(opcoes) > 1 else ""), "opcoes": opcoes}
    # sem comando no README: um .ps1 na raiz do repositorio
    try:
        arquivos = gh_api(f"repos/{dono}/{repo}/contents")
        ps1 = [a for a in arquivos if a.get("name", "").lower().endswith(".ps1")]
    except Exception:
        ps1 = []
    if len(ps1) == 1:
        return {"url": ps1[0]["download_url"], "nome": nome, "desc": desc, "origem": f"arquivo {ps1[0]['name']} do repositorio"}
    raise ValueError("Esse repositorio nao mostra um comando irm no README"
                     + (f" e tem {len(ps1)} arquivos .ps1" if ps1 else "")
                     + ". Abra o README dele e cole o comando irm.")


# Alertas: so avisam. Quem decide se publica e voce (o painel pede confirmacao).
ALERTAS = [
    ("Ativador pirata de Windows/Office: ativa sem licenca (MAS, MSGuides, KMS de terceiros).",
     re.compile(r"masver|Microsoft_Activation_Scripts|massgrave|activated\.win|MSGuides|ospp\.vbs\s*/sethst|slmgr(\.vbs)?\s*/skms|HWID_Activation|KMS38|Ohook|TSforge", re.I)),
    ("Desliga o antivirus (Windows Defender).",
     re.compile(r"Set-MpPreference\s+[^\n]*-Disable(RealtimeMonitoring|BehaviorMonitoring|IOAVProtection)\s+(\$true|1)|DisableAntiSpyware|Add-MpPreference\s+[^\n]*-ExclusionPath\s+['\"]?[A-Z]:\\\\?['\"]?\s", re.I)),
    ("Baixa e executa um programa (.exe/.msi) de fora: confira de onde vem.",
     re.compile(r"(Invoke-WebRequest|iwr|curl|wget|DownloadFile|Start-BitsTransfer)[^\n]+\.(exe|msi)\b", re.I)),
    ("Codigo escondido em base64 (pode esconder o que o script faz de verdade).",
     re.compile(r"-e(nc(odedcommand)?)?\s+[A-Za-z0-9+/=]{80,}|FromBase64String\([^)]{0,20}['\"][A-Za-z0-9+/=]{200,}", re.I)),
]


SEGREDO = re.compile(r"tskey-[a-z]+-\w{10,}|sk-(ant-|proj-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|"
                     r"(senha|password|passwd|pwd|token|apikey|api_key|secret)\s*[=:]\s*['\"][^'\"\s]{6,}['\"]", re.I)


def alertas(texto, *extras):
    alvo = "\n".join([texto, *extras])
    return [msg for msg, rx in ALERTAS if rx.search(alvo)]


def alertas_proprio(codigo):
    """Script proprio vai para o repo publico: alem dos alertas, avisa se parece ter senha ou chave."""
    al = alertas(codigo)
    if SEGREDO.search(codigo):
        al.append("Parece ter senha ou chave no codigo: o repositorio e publico, qualquer pessoa ve.")
    return al


def conteudo_passo(p):
    """Texto do script de um passo do menu (link ou scripts/)."""
    if p.get("script"):
        return True, "", MENU.ler_script(p["script"])
    return conferir(p["url"])


def conferir(url):
    """Baixa e devolve (ok, aviso, texto)."""
    try:
        _, tipo, texto = baixar(url)
    except Exception as e:
        return False, f"O link nao respondeu daqui ({e}). Pode ser o site fora do ar ou bloqueando robos: confirme com 'testar no windows'.", ""
    # Decide pelo CONTEUDO, nao pelo rotulo (Content-Type): tem site que serve o script como text/html,
    # com HTML so dentro dos comentarios (# <b>...</b>) para ficar bonito no navegador.
    inicio = texto.lstrip()[:300].lower()
    if inicio.startswith(("<!doctype", "<html", "<head", "<body", "<?xml")) or re.match(r"<(meta|script|div|title)\b", inicio):
        return False, ("Daqui o painel recebeu uma pagina de site, nao um script. Pode ser link errado (o do site do projeto, "
                       "de download ou de releases), ou o site so entrega o script ao PowerShell de verdade. "
                       "Confirme com 'testar no windows': se la aparecer SINTAXE: OK, pode publicar."), texto[:3000]
    if not texto.strip():
        return False, "O link respondeu vazio.", ""
    return True, "", texto


# ------------------------------------------------------------------ configuracoes

def config():
    itens = []

    def item(nome, ok, valor):
        itens.append({"nome": nome, "ok": ok, "valor": valor})

    cod, out, err = rodar("tailscale", "status", "--json")
    if cod == 0:
        st = json.loads(out)
        eu = st.get("Self", {})
        item("Tailscale", st.get("BackendState") == "Running",
             f"{st.get('BackendState')}. Este PC e {eu.get('HostName')} ({(eu.get('TailscaleIPs') or [''])[0]})")
    else:
        item("Tailscale", False, err.strip() or "nao respondeu")

    try:
        cod_http, _, texto = baixar("https://bmsm.uk/s/kit.ps1", 2000)
        item("bmsm.uk/s/kit.ps1", cod_http == 200 and "Kit de manutencao" in texto, f"HTTP {cod_http}")
    except Exception as e:
        item("bmsm.uk/s/kit.ps1", False, str(e))

    cod, out, _ = rodar("git", "-C", str(REPO), "status", "-sb")
    linha = out.splitlines()[0] if out else ""
    sujo = [l for l in out.splitlines()[1:] if l.strip()]
    _, ultimo, _ = rodar("git", "-C", str(REPO), "log", "-1", "--format=%h %s (%cr)")
    item("Repositorio", cod == 0 and "ahead" not in linha and not sujo,
         f"{linha.replace('## ', '')}{'. ' + str(len(sujo)) + ' arquivo(s) sem commit' if sujo else ''}. Ultimo: {ultimo.strip()}")

    cod, out, _ = rodar("gh", "run", "list", "-R", "Bmsm13/acesso", "-L", "1",
                        "--json", "conclusion,status,displayTitle")
    try:
        r = json.loads(out)[0]
        item("Teste no Windows (GitHub)", r["conclusion"] == "success",
             f"{r['conclusion'] or r['status']}: {r['displayTitle'][:70]}")
    except (ValueError, IndexError, KeyError):
        item("Teste no Windows (GitHub)", False, "sem resposta do gh")

    try:
        pub = CHAVE_PUB.read_text().split()[1]
        no_acesso = pub in (REPO / "acesso.ps1").read_text()
        _, fp, _ = rodar("ssh-keygen", "-lf", str(CHAVE_PUB))
        item("Chave SSH deste PC", no_acesso,
             (fp.split()[1] if fp else pub[:20]) + (". E a que o acesso.ps1 autoriza." if no_acesso else ". DIFERENTE da que o acesso.ps1 autoriza."))
    except (OSError, IndexError) as e:
        item("Chave SSH deste PC", False, str(e))

    ch = chave_ts()
    if ch:
        try:
            n = len(ts_api("GET", "tailnet/-/devices").get("devices", []))
            item("Chave da API do Tailscale", True, f"tskey-api-...{ch[-4:]}. Funciona ({n} aparelhos na rede).")
        except Exception as e:
            item("Chave da API do Tailscale", False, f"tskey-api-...{ch[-4:]}. {e}")
    else:
        item("Chave da API do Tailscale", False, "nao configurada: sem ela nao da para tirar PC da rede")
    if WINDOWS:
        cod, _, _ = rodar("schtasks", "/Query", "/TN", "bmsm-kit-pendentes")
        item("Remocoes pendentes (tarefa agendada)", cod == 0, "bmsm-kit-pendentes " + ("agendada" if cod == 0 else "ausente"))
    else:
        cod, out, _ = rodar("systemctl", "--user", "is-active", "bmsm-kit-pendentes.timer")
        item("Remocoes pendentes (timer)", out.strip() == "active", f"bmsm-kit-pendentes.timer {out.strip() or 'ausente'}")
    do_aviso()
    n = len(_aviso["dados"])
    item("Dados do acesso.ps1 (bmsm.uk/aviso)", not _aviso["erro"],
         _aviso["erro"] or f"{n} registro(s) guardados (PCs prontos e pedidos de acesso). Chega a cada vez que alguem roda o acesso.")
    item("Fichas dos clientes", True, f"{FICHAS} (so neste PC, fora do repositorio)")
    return itens


# ------------------------------------------------------------------ http

TIPOS = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
         ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json"}


class Confirmar(Exception):
    """Pede confirmacao na tela antes de seguir."""
    def __init__(self, msg, alertas):
        super().__init__(msg)
        self.alertas = alertas


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def responder(self, cod, corpo, tipo="application/json"):
        b = corpo.encode() if isinstance(corpo, str) else corpo
        self.send_response(cod)
        self.send_header("Content-Type", tipo + "; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def json(self, cod, obj):
        self.responder(cod, json.dumps(obj, ensure_ascii=False))

    def do_GET(self):
        rota = self.path.split("?")[0]
        try:
            if rota == "/api/clientes":
                return self.json(200, clientes())
            q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
            if rota == "/api/menu":
                return self.json(200, {"menu": MENU.ler(), "scripts": MENU.scripts()})
            if rota == "/api/relatorios":
                _aviso["quando"] = 0.0 if q.get("fresco") else _aviso["quando"]
                return self.json(200, relatorios())
            if rota == "/api/relatorios/ver":
                do_aviso()
                r = next((p | {"chave": chave_rel(p)} for p in _aviso["dados"] if p.get("tipo") == "relatorio" and chave_rel(p) == q.get("chave")), None)
                if r and r["chave"].startswith("r2:"):   # o texto mora no R2: pede ao worker
                    token = next(l.split("=", 1)[1].strip() for l in AVISO_ENV.read_text().splitlines() if l.startswith("PAINEL_TOKEN="))
                    req = urllib.request.Request(AVISO_URL, headers={"Authorization": f"Bearer {token}", "x-chave": r["chave"], "User-Agent": "bmsm-kit"})
                    r["texto"] = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", "replace")
                return self.json(200 if r else 404, r or {"erro": "relatorio nao encontrado"})
            if rota == "/api/pedidos":
                return self.json(200, pedidos())
            if rota == "/api/scripts":
                return self.json(200, MENU.scripts())
            if rota == "/api/scripts/ler":
                return self.json(200, {"nome": q.get("nome"), "codigo": MENU.ler_script(q.get("nome"))})
            if rota == "/api/ias":
                return self.json(200, ia.listar())
            if rota == "/api/config":
                return self.json(200, config())
        except Exception as e:
            return self.json(500, {"erro": str(e)})
        if rota.startswith("/api/"):
            return self.responder(404, "nao achei", "text/plain")
        base = WEB.resolve()
        arq = (WEB / rota.lstrip("/")).resolve()
        if not (arq.is_file() and base in arq.parents):
            arq = WEB / "index.html"   # rota da tela: quem resolve e o app
        if not arq.is_file():
            return self.responder(500, "Tela nao gerada: rode 'pnpm build' em painel/app (o bmsm-kit faz isso).", "text/plain")
        return self.responder(200, arq.read_bytes(), TIPOS.get(arq.suffix, "application/octet-stream"))
        self.responder(404, "nao achei", "text/plain")

    def do_POST(self):
        # outro site aberto no navegador nao pode mexer em nada aqui
        origem = self.headers.get("Origin", "")
        if origem and origem not in (f"http://127.0.0.1:{PORTA}", f"http://localhost:{PORTA}"):
            return self.json(403, {"erro": "origem recusada"})
        try:
            d = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except ValueError:
            return self.json(400, {"erro": "json invalido"})
        try:
            return self.json(200, self.post(self.path, d))
        except Confirmar as e:
            return self.json(409, {"erro": str(e), "alertas": e.alertas})
        except (ValueError, LookupError, KeyError) as e:
            return self.json(400, {"erro": str(e)})
        except Exception as e:
            return self.json(500, {"erro": str(e)})

    def post(self, rota, d):
        if rota == "/api/clientes/ficha":
            with TRAVA:
                fichas = ler_fichas()
                f = fichas.setdefault(d["id"], {})
                for k in ("apelido", "usuario", "telefone", "senha", "notas"):
                    if k in d:
                        f[k] = str(d[k]).strip()
                gravar_fichas(fichas)
            return {"msg": "Ficha salva."}
        if rota == "/api/clientes/historico":
            texto = str(d.get("texto", "")).strip()
            if not texto:
                raise ValueError("Escreva o que foi feito.")
            with TRAVA:
                fichas = ler_fichas()
                fichas.setdefault(d["id"], {}).setdefault("historico", []).insert(0, {"quando": agora(), "texto": texto})
                gravar_fichas(fichas)
            return {"msg": "Anotado."}
        if rota == "/api/clientes/pi":
            abrir_pi(achar_cliente(d.get("id")))
            return {"msg": "Pi abrindo no terminal, pelo SSH (nao aparece na tela do cliente)."}
        if rota == "/api/clientes/tela":
            return tela_iniciar(achar_cliente(d.get("id")))
        if rota == "/api/clientes/tela/estado":
            return TELA_JOBS.get(d.get("id")) or {"fim": True, "erro": "", "msg": "", "fase": ""}
        if rota == "/api/clientes/arquivos":
            c = achar_cliente(d.get("id"))
            return {"msg": f"Arquivos abertos: {abrir_arquivos(c)}"}
        if rota == "/api/clientes/ssh":
            c = achar_cliente(d.get("id"))
            abrir_ssh(c)
            return {"msg": f"Terminal aberto: ssh {c['usuario']}@{c['ip']}"}

        if rota == "/api/pedidos/aprovar":   # aprova (ou recusa) sem abrir site: o bmsm.uk entrega a chave ao PC
            token = next(l.split("=", 1)[1].strip() for l in AVISO_ENV.read_text().splitlines() if l.startswith("PAINEL_TOKEN="))
            corpo = json.dumps({"pc": d.get("pc"), "acao": "recusar" if d.get("recusar") else "aprovar"}).encode()
            req = urllib.request.Request(AVISO_URL, method="PATCH", data=corpo, headers={
                "Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "bmsm-kit"})
            try:
                r = json.loads(urllib.request.urlopen(req, timeout=30).read())
            except urllib.error.HTTPError as e:
                r = json.loads(e.read() or b"{}")
            _aviso["quando"] = 0.0
            if r.get("erro"):
                raise RuntimeError(r["erro"])
            return {"msg": f"{d.get('pc')}: {r.get('msg')}. O PC entra na rede em alguns segundos." if r.get("msg") == "aprovado" else f"{d.get('pc')}: {r.get('msg')}"}
        if rota == "/api/relatorios/apagar":
            apagar_aviso(str(d.get("chave", "")))
            return {"msg": "Relatorio apagado."}
        if rota == "/api/clientes/remover":
            return {"msg": remover(d.get("id"), d.get("nivel"))}
        if rota == "/api/clientes/mostrar":
            mexer_ficha(d["id"], lambda f: f.pop("oculto", None))
            return {"msg": "Voltou para a lista."}
        if rota == "/api/clientes/cancelar-remocao":
            mexer_ficha(d["id"], lambda f: f.pop("remocao", None))
            return {"msg": "Remocao cancelada."}
        if rota == "/api/config/tailscale":
            gravar_chave_ts(d.get("chave", ""))
            return {"msg": "Chave salva neste PC."}
        # ---------------------------------------------- links
        if rota == "/api/link/resolver":
            return resolver(d.get("url", ""))
        if rota == "/api/link/ver":
            url = resolver(d.get("url", ""))["url"]
            ok, aviso, texto = conferir(url)
            return {"url": url, "ok": ok, "aviso": aviso, "texto": texto[:60000], "alertas": alertas(texto, url) if ok else []}

        # ---------------------------------------------- menu do kit
        if rota == "/api/menu/publicar":
            menu = d.get("menu")
            MENU.validar(menu)
            if not d.get("confirmado"):
                al = []
                vistos = set()
                for onde, p in MENU.passos(menu):
                    chave = p.get("url") or p.get("script")
                    if chave in vistos:
                        continue
                    vistos.add(chave)
                    ok, aviso, texto = conteudo_passo(p)
                    for x in ([aviso] if not ok else []) + alertas(texto, p.get("url", "")):
                        al.append(f"{onde}: {x}")
                if al:
                    raise Confirmar("O menu tem pontos de atencao.", al)
            with TRAVA:
                # a "ia no kit" se edita em config, nao no rascunho do menu: preserva a que esta publicada
                atual = MENU.ler()
                if "ia" in atual:
                    menu["ia"] = atual["ia"]
                MENU.gravar(menu)
                msg = publicar_git(["menu.json"], d.get("mensagem") or "menu do kit: alterado pelo painel")
            return {"msg": msg, "menu": menu}
        if rota == "/api/menu/ia":
            modo = d.get("modo")
            if modo not in kitmenu.MODOS_IA:
                raise ValueError("modo desconhecido")
            with TRAVA:
                menu = MENU.ler()
                menu["ia"] = {"modo": modo}
                MENU.gravar(menu)
                msg = publicar_git(["menu.json"], f"ia no kit: {modo}")
            return {"msg": msg, "modo": modo}

        # ---------------------------------------------- scripts proprios
        if rota == "/api/scripts/salvar":
            nome = MENU.nome_ok(d.get("nome"))
            codigo = str(d.get("codigo", ""))
            if not codigo.strip():
                raise ValueError("Script vazio.")
            al = alertas_proprio(codigo)
            if al and not d.get("confirmado"):
                raise Confirmar("O script tem pontos de atencao.", al)
            with TRAVA:
                MENU.gravar_script(nome, codigo)
                msg = publicar_git([f"scripts/{nome}"], f"scripts: {nome}")
            return {"msg": msg, "scripts": MENU.scripts()}
        if rota == "/api/scripts/apagar":
            nome = MENU.nome_ok(d.get("nome"))
            with TRAVA:
                MENU.apagar_script(nome)
                msg = publicar_git([f"scripts/{nome}"], f"scripts: apaga {nome}")
            return {"msg": msg, "scripts": MENU.scripts()}
        if rota == "/api/scripts/importar":
            r = resolver(d.get("url", ""))
            ok, aviso, texto = conferir(r["url"])
            nome = re.sub(r"[^a-z0-9._-]+", "-", r["nome"].lower()).strip("-.")[:50] or "script"
            return {"nome": f"{nome}.ps1", "codigo": texto, "url": r["url"], "aviso": "" if ok else aviso}

        # ---------------------------------------------- IAs
        if rota == "/api/ias/salvar":
            iid = ia.salvar(d.get("ia") or {})
            return {"msg": "IA salva.", "id": iid, **ia.listar()}
        if rota == "/api/ias/remover":
            ia.remover(d.get("id"))
            return {"msg": "IA removida.", **ia.listar()}
        if rota == "/api/ias/padrao":
            ia.padrao(d.get("id"))
            return {"msg": "IA padrao trocada.", **ia.listar()}
        if rota == "/api/ias/ativar":
            ia.ativar(d.get("id"), bool(d.get("ativa")))
            return {"msg": "IA ligada." if d.get("ativa") else "IA desligada.", **ia.listar()}
        if rota == "/api/ias/testar":
            return {"msg": ia.testar(d.get("id"))}
        if rota == "/api/ia/chat":
            if d.get("modo") == "menu":
                ctx = "Scripts proprios disponiveis (scripts/): " + (", ".join(s["nome"] for s in MENU.scripts()) or "nenhum")
                r = ia.chat(str(d.get("codigo", "")), d.get("historico") or [], d.get("mensagem", ""), d.get("ia"), "menu", ctx)
                if r["codigo"] is not None:   # a proposta tem de ser um menu valido, senao nem aparece para aplicar
                    try:
                        novo = json.loads(r["codigo"])
                        MENU.validar(novo)
                        r["codigo"] = json.dumps(novo, ensure_ascii=False, indent=2)
                        r["diff"] = ia.diff(str(d.get("codigo", "")), r["codigo"])
                    except (ValueError, KeyError, TypeError) as e:
                        r["texto"] += f"\n\n[o painel recusou a proposta: menu invalido ({e}). Peca de novo ou use outra IA.]"
                        r["codigo"], r["diff"] = None, []
                return r
            return ia.chat(str(d.get("codigo", "")), d.get("historico") or [], d.get("mensagem", ""), d.get("ia"))
        if rota == "/api/ia/conteudo":   # texto do script de um link ou de scripts/, para abrir no chat
            p = {"script": d["script"]} if d.get("script") else {"url": resolver(d.get("url", ""))["url"]}
            ok, aviso, codigo = conteudo_passo(p)
            return {"codigo": codigo, "aviso": "" if ok else aviso, "url": p.get("url", "")}
        if rota in ("/api/ia/analisar", "/api/ia/corrigir"):
            codigo = d.get("codigo")
            if codigo is None:
                p = {"script": d["script"]} if d.get("script") else {"url": resolver(d.get("url", ""))["url"]}
                ok, aviso, codigo = conteudo_passo(p)
                if not ok and not codigo:
                    raise ValueError(aviso)
            if rota == "/api/ia/analisar":
                return ia.analisar(codigo, d.get("ia"))
            return ia.corrigir(codigo, d.get("pedido", ""), d.get("ia"))
        # ---------------------------------------------- testar no Windows do GitHub
        if rota == "/api/teste/rodar":
            alvo = str(d.get("script") or d.get("url") or "").strip()
            if d.get("url"):
                alvo = resolver(alvo)["url"]
            elif not MENU.nome_ok(alvo) or not (MENU.pasta / alvo).is_file():
                raise ValueError("Script nao encontrado: salve antes de testar.")
            antes = time.time()
            cod, out, err = rodar("gh", "workflow", "run", "testar-script.yml", "-R", REPO_GH, "-f", f"alvo={alvo}", timeout=30)
            if cod != 0:
                raise RuntimeError(f"o GitHub recusou: {(err or out).strip()[:200]}")
            for _ in range(20):   # o run aparece na lista em alguns segundos
                time.sleep(2)
                cod, out, _ = rodar("gh", "run", "list", "-R", REPO_GH, "--workflow", "testar-script.yml", "-L", "5",
                                    "--json", "databaseId,displayTitle,createdAt")
                for r in json.loads(out or "[]"):
                    criado = dt.datetime.fromisoformat(r["createdAt"].replace("Z", "+00:00")).timestamp()
                    if r["displayTitle"] == f"testar {alvo}" and criado >= antes - 30:
                        return {"id": r["databaseId"], "msg": f"teste de {alvo} na fila do GitHub"}
            raise RuntimeError("o teste nao apareceu no GitHub; veja em github.com/Bmsm13/acesso/actions")
        if rota == "/api/teste/estado":
            rid = str(int(d.get("id")))
            cod, out, err = rodar("gh", "run", "view", rid, "-R", REPO_GH, "--json", "status,conclusion,url")
            if cod != 0:
                raise RuntimeError(err.strip()[:200])
            st = json.loads(out)
            saida = ""
            if st["status"] == "completed":
                _, log, _ = rodar("gh", "run", "view", rid, "-R", REPO_GH, "--log", timeout=60)
                linhas = []
                for l in log.splitlines():
                    partes = l.split("\t", 2)
                    if len(partes) == 3 and partes[1] == "Roda o script":
                        linhas.append(re.sub(r"^\S+Z ", "", partes[2]))
                i = next((k for k, l in enumerate(linhas) if l.startswith("===")), 0)
                saida = "\n".join(x for x in linhas[i:] if not x.startswith("##[")) or log[-4000:]
            return {**st, "saida": saida[-60000:]}
        raise LookupError("rota desconhecida")


if __name__ == "__main__":
    if "--pendentes" in sys.argv:      # chamado pelo timer bmsm-kit-pendentes
        processar_pendentes()
        sys.exit(0)
    threading.Thread(target=vigia_pendentes, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORTA), H)
    url = f"http://127.0.0.1:{PORTA}"
    print(f"Painel em {url}  (Ctrl+C para fechar)")
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
