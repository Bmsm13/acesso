"""Menu do kit (menu.json) e scripts proprios (scripts/*.ps1): ler, conferir e publicar.

menu.json -> {"versao": 1, "itens": [item, ...]}
  interno   {tipo, id, nome, oculto?, antes: [passo], depois: [passo]}   id: acesso|tela|diagnostico|limpeza|licenca|reparos|pi|piremover
  script    {tipo, nome, desc?, url|script, janela?, oculto?}           janela: abre em outra janela (programas com tela)
  submenu   {tipo, nome, desc?, itens: [item], oculto?}
  sequencia {tipo, nome, desc?, passos: [passo], oculto?}
  passo     {nome, url} ou {nome, script}                               script: nome do arquivo em scripts/
"""
import json
import re
from pathlib import Path

MODOS_IA = {"desligada", "apisfreellm"}   # ajuda da IA no kit quando da erro (config > ia no kit)
INTERNOS = {"acesso", "tela", "diagnostico", "limpeza", "licenca", "reparos", "pi", "piremover"}
TIPOS = {"interno", "script", "submenu", "sequencia"}
NOME_SCRIPT = re.compile(r"^[a-z0-9][a-z0-9._-]{0,60}\.(ps1|cmd|bat)$")


class Menu:
    def __init__(self, repo: Path):
        self.repo = repo
        self.arq = repo / "menu.json"
        self.pasta = repo / "scripts"

    # -------------------------------------------------------------- menu
    def ler(self):
        return json.loads(self.arq.read_text(encoding="utf-8"))

    def validar(self, menu):
        if not isinstance(menu, dict) or not isinstance(menu.get("itens"), list):
            raise ValueError("menu invalido")
        vistos = set()

        def passo(p, onde):
            if not isinstance(p, dict) or not str(p.get("nome", "")).strip():
                raise ValueError(f"{onde}: passo sem nome")
            if bool(p.get("url")) == bool(p.get("script")):
                raise ValueError(f"{onde}: o passo '{p.get('nome')}' precisa de um link OU de um script")
            if p.get("url") and not re.match(r"^https?://\S+$", p["url"]):
                raise ValueError(f"{onde}: link invalido em '{p['nome']}'")
            if p.get("script") and not (self.pasta / p["script"]).is_file():
                raise ValueError(f"{onde}: o script '{p['script']}' nao existe em scripts/")

        def itens(lista, onde, nivel):
            if nivel > 4:
                raise ValueError("submenu fundo demais (maximo 4 niveis)")
            for it in lista:
                t = it.get("tipo")
                if t not in TIPOS:
                    raise ValueError(f"{onde}: tipo desconhecido {t!r}")
                if not str(it.get("nome", "")).strip():
                    raise ValueError(f"{onde}: item sem nome")
                nome = f"{onde} > {it['nome']}"
                if t == "interno":
                    if it.get("id") not in INTERNOS:
                        raise ValueError(f"{nome}: opcao interna desconhecida")
                    if it["id"] in vistos:
                        raise ValueError(f"{nome}: opcao interna repetida")
                    vistos.add(it["id"])
                    for k in ("antes", "depois"):
                        for p in it.get(k) or []:
                            passo(p, f"{nome} ({k})")
                elif t == "script":
                    passo(it, nome)
                elif t == "sequencia":
                    if not it.get("passos"):
                        raise ValueError(f"{nome}: sequencia sem passos")
                    for p in it["passos"]:
                        passo(p, nome)
                elif t == "submenu":
                    itens(it.get("itens") or [], nome, nivel + 1)

        itens(menu["itens"], "menu", 1)
        if "ia" in menu and (menu["ia"] or {}).get("modo") not in MODOS_IA:
            raise ValueError("ia do kit: modo desconhecido")

    def passos(self, menu):
        """Todos os scripts que o menu roda: [(onde, passo)]."""
        out = []

        def itens(lista, onde):
            for it in lista:
                nome = f"{onde} > {it['nome']}" if onde else it["nome"]
                if it["tipo"] == "interno":
                    out.extend((f"{nome} (antes)", p) for p in it.get("antes") or [])
                    out.extend((f"{nome} (depois)", p) for p in it.get("depois") or [])
                elif it["tipo"] == "script":
                    out.append((nome, it))
                elif it["tipo"] == "sequencia":
                    out.extend((nome, p) for p in it["passos"])
                elif it["tipo"] == "submenu":
                    itens(it.get("itens") or [], nome)

        itens(menu["itens"], "")
        return out

    def gravar(self, menu):
        self.arq.write_text(json.dumps(menu, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    # -------------------------------------------------------------- scripts
    def nome_ok(self, nome):
        nome = str(nome or "").strip().lower()
        if not NOME_SCRIPT.match(nome):
            raise ValueError("Nome do script: letras minusculas, numeros, ponto, hifen ou _, terminando em .ps1 (ou .cmd/.bat).")
        return nome

    def scripts(self):
        usados = {}
        try:
            for onde, p in self.passos(self.ler()):
                if p.get("script"):
                    usados.setdefault(p["script"], []).append(onde)
        except (OSError, ValueError, KeyError):
            pass
        return [{"nome": f.name, "tamanho": f.stat().st_size, "usado_em": usados.get(f.name, [])}
                for f in sorted(self.pasta.glob("*")) if NOME_SCRIPT.match(f.name)]

    def ler_script(self, nome):
        f = self.pasta / self.nome_ok(nome)
        if not f.is_file():
            raise LookupError("script nao encontrado")
        return f.read_text(encoding="utf-8")

    def gravar_script(self, nome, codigo):
        self.pasta.mkdir(exist_ok=True)
        # fim de linha sempre LF: o PowerShell le os dois, e o diff no painel fica limpo
        (self.pasta / self.nome_ok(nome)).write_text(codigo.replace("\r\n", "\n"), encoding="utf-8", newline="\n")

    def apagar_script(self, nome):
        nome = self.nome_ok(nome)
        uso = next((s["usado_em"] for s in self.scripts() if s["nome"] == nome), [])
        if uso:
            raise ValueError(f"Esta em uso no menu ({'; '.join(uso)}). Tire de la antes de apagar.")
        (self.pasta / nome).unlink(missing_ok=True)
