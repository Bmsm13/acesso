#!/usr/bin/env python3
"""Painel local para a lista de scripts de terceiros do kit (opcao 6).

Uso:  python3 painel/painel.py      -> abre http://127.0.0.1:8790

Le e grava ../terceiros.txt. Cada mudanca vira um commit e um push no main
(o kit le a lista do GitHub, entao so aparece no cliente depois do push).
So escuta em 127.0.0.1. Biblioteca padrao, sem dependencias.
"""
import json
import re
import subprocess
import threading
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORTA = 8790
REPO = Path(__file__).resolve().parent.parent
LISTA = REPO / "terceiros.txt"
TRAVA = threading.Lock()

# Assinaturas de ativador: nao entram na lista (ver README)
ATIVADOR = re.compile(r"masver|Microsoft_Activation_Scripts|massgrave|MSGuides|ospp\.vbs\s*/sethst|slmgr(\.vbs)?\s*/skms|kms[0-9]*\.", re.I)


def ler():
    cabecalho, itens = [], []
    for linha in LISTA.read_text(encoding="utf-8").splitlines():
        s = linha.strip()
        if not s or s.startswith("#"):
            if not itens:
                cabecalho.append(linha)
            continue
        c = [x.strip() for x in s.split("|")]
        if len(c) >= 3 and re.match(r"https?://", c[2]):
            itens.append({"nome": c[0], "desc": c[1], "url": c[2]})
    while cabecalho and not cabecalho[-1].strip():
        cabecalho.pop()
    return cabecalho, itens


def gravar(cabecalho, itens, mensagem):
    corpo = "\n".join(cabecalho) + "\n\n" + "".join(f"{i['nome']} | {i['desc']} | {i['url']}\n" for i in itens)
    LISTA.write_text(corpo, encoding="utf-8")
    def git(*a):
        return subprocess.run(["git", "-C", str(REPO), *a], capture_output=True, text=True)
    git("add", "terceiros.txt")
    c = git("commit", "-m", f"terceiros: {mensagem}")
    if c.returncode != 0 and "nothing to commit" not in c.stdout + c.stderr:
        return f"commit falhou: {c.stderr.strip() or c.stdout.strip()}"
    p = git("push", "-q", "origin", "main")
    if p.returncode != 0:
        return f"gravado e commitado, mas o push falhou: {p.stderr.strip()}"
    return "publicado (aparece no kit em ate ~5 min)"


def baixar(url):
    # mesmo User-Agent do irm: tem site que devolve pagina para navegador e script para o PowerShell
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT; Windows NT 10.0; pt-BR) WindowsPowerShell/5.1.26100"})
    with urllib.request.urlopen(req, timeout=20) as r:
        tipo = r.headers.get("Content-Type", "")
        dado = r.read(400_000)
    texto = dado.decode("utf-8", "replace")
    return tipo, texto


def extrair_url(texto):
    m = re.search(r"https?://[^\s\"'|)]+", texto or "")
    return m.group(0) if m else None


def conferir(url):
    """Baixa e devolve (ok, aviso, trecho)."""
    try:
        tipo, texto = baixar(url)
    except Exception as e:
        return False, f"o link nao respondeu: {e}", ""
    inicio = texto.lstrip()[:200].lower()
    if "text/html" in tipo or inicio.startswith("<!doctype") or inicio.startswith("<html"):
        return False, "o link devolve uma pagina de site, nao um script (pegue o link do irm)", texto[:3000]
    if ATIVADOR.search(texto):
        return False, "parece ativador de Windows/Office: nao entra na lista", texto[:3000]
    return True, "", texto


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def responder(self, cod, corpo, tipo="application/json"):
        b = corpo.encode() if isinstance(corpo, str) else corpo
        self.send_response(cod)
        self.send_header("Content-Type", tipo + "; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def json(self, cod, obj):
        self.responder(cod, json.dumps(obj, ensure_ascii=False))

    def do_GET(self):
        if self.path == "/":
            return self.responder(200, PAGINA, "text/html")
        if self.path == "/api/lista":
            return self.json(200, ler()[1])
        self.responder(404, "nao achei", "text/plain")

    def do_POST(self):
        # outro site aberto no navegador nao pode mexer na lista
        origem = self.headers.get("Origin", "")
        if origem and origem not in (f"http://127.0.0.1:{PORTA}", f"http://localhost:{PORTA}"):
            return self.json(403, {"erro": "origem recusada"})
        try:
            d = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except ValueError:
            return self.json(400, {"erro": "json invalido"})

        if self.path == "/api/ver":
            url = extrair_url(d.get("url", ""))
            if not url:
                return self.json(400, {"erro": "nao achei um link"})
            ok, aviso, texto = conferir(url)
            return self.json(200, {"url": url, "ok": ok, "aviso": aviso, "texto": texto[:60000]})

        with TRAVA:
            cab, itens = ler()
            if self.path == "/api/adicionar":
                nome, desc = d.get("nome", "").strip(), d.get("desc", "").strip()
                url = extrair_url(d.get("url", ""))
                if not nome or not url:
                    return self.json(400, {"erro": "preencha nome e link"})
                if "|" in nome + desc:
                    return self.json(400, {"erro": "nome e descricao nao podem ter |"})
                if any(i["url"] == url for i in itens):
                    return self.json(400, {"erro": "esse link ja esta na lista"})
                ok, aviso, _ = conferir(url)
                if not ok:
                    return self.json(400, {"erro": aviso})
                itens.append({"nome": nome, "desc": desc or "-", "url": url})
                msg = gravar(cab, itens, nome)
            elif self.path == "/api/remover":
                n = int(d.get("i", -1))
                if not 0 <= n < len(itens):
                    return self.json(400, {"erro": "item invalido"})
                nome = itens.pop(n)["nome"]
                msg = gravar(cab, itens, f"remove {nome}")
            elif self.path == "/api/mover":
                n, para = int(d.get("i", -1)), int(d.get("para", -1))
                if not (0 <= n < len(itens) and 0 <= para < len(itens)):
                    return self.json(400, {"erro": "posicao invalida"})
                itens.insert(para, itens.pop(n))
                msg = gravar(cab, itens, f"reordena {itens[para]['nome']}")
            else:
                return self.json(404, {"erro": "nao achei"})
            return self.json(200, {"msg": msg, "lista": itens})


PAGINA = r"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kit - scripts de terceiros</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--tx:#1d2330;--mut:#667085;--bd:#e3e6eb;--pri:#2563eb;--red:#c62828;--ok:#1b7f3b;--warn:#a15c00}
@media (prefers-color-scheme:dark){:root{--bg:#14171c;--card:#1c2027;--tx:#e6e8eb;--mut:#98a2b3;--bd:#2c323b;--pri:#5b8cff;--red:#ff6b6b;--ok:#4cc27a;--warn:#f0b35b}}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--tx)}
main{max-width:860px;margin:0 auto;padding:28px 18px 60px}
h1{font-size:22px;margin:0 0 4px}p.sub{color:var(--mut);margin:0 0 22px}
code{background:var(--bd);padding:1px 6px;border-radius:5px;font-size:13px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:18px;margin-bottom:18px}
h2{font-size:16px;margin:0 0 12px}
label{display:block;font-size:13px;color:var(--mut);margin:10px 0 4px}
input{width:100%;padding:9px 11px;border:1px solid var(--bd);border-radius:8px;background:var(--bg);color:var(--tx);font:inherit}
.row{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}
button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid var(--bd);background:var(--card);color:var(--tx);cursor:pointer}
button.pri{background:var(--pri);border-color:var(--pri);color:#fff}button.del{color:var(--red)}
button:disabled{opacity:.5;cursor:default}
ol{list-style:none;margin:0;padding:0}
li{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--bd)}li:first-child{border-top:0}
.num{width:30px;height:30px;border-radius:50%;background:var(--bd);display:grid;place-items:center;font-weight:600;flex:none}
.info{flex:1;min-width:0}.info b{display:block}.info small{color:var(--mut);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acoes{display:flex;gap:4px}.acoes button{padding:5px 9px}
#msg{min-height:22px;font-size:14px;margin-top:10px}.ok{color:var(--ok)}.erro{color:var(--red)}.warn{color:var(--warn)}
pre{max-height:380px;overflow:auto;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:12px;font-size:12px;white-space:pre-wrap;word-break:break-all;margin:12px 0 0}
.vazio{color:var(--mut);padding:8px 0}
</style></head><body><main>
<h1>Scripts de terceiros</h1>
<p class="sub">O que estiver aqui aparece numerado na <b>opção 6</b> do <code>irm bmsm.uk/s/kit.ps1 | iex</code>. Toda mudança é publicada na hora e chega ao kit em até ~5 min.</p>

<div class="card">
<h2>Acrescentar</h2>
<label for="url">Link ou o comando inteiro (pode colar <code>irm https://... | iex</code>)</label>
<input id="url" placeholder="irm https://christitus.com/win | iex">
<label for="nome">Nome no menu</label>
<input id="nome" placeholder="WinUtil (Chris Titus)">
<label for="desc">O que faz (aparece embaixo do nome)</label>
<input id="desc" placeholder="programas, ajustes, atualizacoes">
<div class="row"><button id="bver">Ver o script antes</button><button class="pri" id="badd">Acrescentar e publicar</button></div>
<div id="msg"></div>
<pre id="previa" hidden></pre>
</div>

<div class="card"><h2>Na lista (ordem = número no menu)</h2><ol id="lista"></ol></div>
</main>
<script>
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function aviso(t, cls){ const m=$('#msg'); m.textContent=t; m.className=cls||''; }
async function api(rota, dados){
  const r = await fetch(rota, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(dados)});
  const j = await r.json(); if(!r.ok) throw new Error(j.erro||'erro'); return j;
}
function desenhar(itens){
  const ol=$('#lista');
  if(!itens.length){ ol.innerHTML='<li class="vazio">Lista vazia.</li>'; return; }
  ol.innerHTML = itens.map((it,i)=>`<li><span class="num">${i+1}</span>
    <div class="info"><b>${esc(it.nome)}</b><small>${esc(it.desc)}</small><small>${esc(it.url)}</small></div>
    <div class="acoes"><button title="Subir" ${i?'':'disabled'} data-m="${i}" data-p="${i-1}">▲</button>
    <button title="Descer" ${i<itens.length-1?'':'disabled'} data-m="${i}" data-p="${i+1}">▼</button>
    <button class="del" data-r="${i}" data-n="${esc(it.nome)}">Remover</button></div></li>`).join('');
}
async function carregar(){ desenhar(await (await fetch('/api/lista')).json()); }
$('#lista').addEventListener('click', async e=>{
  const b=e.target.closest('button'); if(!b) return;
  try{
    if(b.dataset.r!==undefined){
      if(!confirm(`Remover "${b.dataset.n}" do kit?`)) return;
      aviso('Publicando...'); const j=await api('/api/remover',{i:+b.dataset.r}); desenhar(j.lista); aviso(j.msg,'ok');
    } else if(b.dataset.m!==undefined){
      aviso('Publicando...'); const j=await api('/api/mover',{i:+b.dataset.m,para:+b.dataset.p}); desenhar(j.lista); aviso(j.msg,'ok');
    }
  }catch(err){ aviso(err.message,'erro'); }
});
$('#bver').onclick = async ()=>{
  const p=$('#previa'); aviso('Baixando...');
  try{ const j=await api('/api/ver',{url:$('#url').value});
    p.hidden=false; p.textContent=j.texto||'(vazio)';
    aviso(j.ok ? `Script de ${j.url} — leia antes: ele roda como administrador no cliente.` : j.aviso, j.ok?'warn':'erro');
  }catch(err){ p.hidden=true; aviso(err.message,'erro'); }
};
$('#badd').onclick = async ()=>{
  const b=$('#badd'); b.disabled=true; aviso('Conferindo o link e publicando...');
  try{ const j=await api('/api/adicionar',{url:$('#url').value,nome:$('#nome').value,desc:$('#desc').value});
    desenhar(j.lista); aviso(j.msg,'ok'); $('#url').value=$('#nome').value=$('#desc').value=''; $('#previa').hidden=true;
  }catch(err){ aviso(err.message,'erro'); } finally{ b.disabled=false; }
};
carregar();
</script></body></html>"""


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORTA), H)
    url = f"http://127.0.0.1:{PORTA}"
    print(f"Painel em {url}  (Ctrl+C para fechar)")
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
