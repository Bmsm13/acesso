# acesso

Libera acesso remoto (SSH + Tailscale) num Windows para manutenção.

Abra o **PowerShell** e cole:

```powershell
irm bmsm.uk/s/acesso.ps1 | iex
```

Clique em **Sim** quando o Windows pedir permissão. O pedido de acesso é enviado
sozinho para aprovação (via `bmsm.uk/aviso` → Telegram). **Não** faça login
com a sua conta.

**Linux** (Debian, Ubuntu, antiX, Mint, Fedora, Arch; também em pendrive live): abra o terminal e cole

```sh
curl -fsSL bmsm.uk/s/acesso.sh | sudo sh
```

Mesmo caminho do Windows: liga o SSH, autoriza a chave, pede aprovação com código (painel/Telegram),
entra no Tailscale com chave de um uso (`tag:cliente`) e manda o "pronto". Teste: `teste-linux` no
GitHub Actions. No painel, só o SSH serve para PC Linux: diagnóstico, tela e remoção usam PowerShell.

O script só contém uma chave SSH **pública**. Leia o `acesso.ps1` antes de rodar.

## kit (menu de manutenção)

```powershell
irm bmsm.uk/s/kit.ps1 | iex
```

O menu vem do **`menu.json`**, lido na hora do GitHub (sem rede: só as opções internas). Editado com tela no
painel local (`bmsm-kit`, **menu do kit**), que publica sozinho.

- **Opções internas** (código no `kit.ps1`): acesso remoto (roda o `acesso.ps1`), diagnóstico (disco, SMART, RAM,
  bateria, inicialização; salva .txt na Área de Trabalho), limpeza segura (temporários, Windows Update; lixeira só com
  confirmação à parte), licença (estado do Windows/Office, chave OEM da placa ou chave comprada) e reparos (DISM/SFC,
  rede, fila de impressão, chkdsk, ponto de restauração). Cada uma aceita scripts para **rodar antes** e **depois**.
- **Script**: um link (GitHub, URL ou `irm`) ou um script próprio de `scripts/`. Pode abrir em outra janela.
- **Submenu** (até 4 níveis) e **sequência** (vários scripts, um depois do outro, numa opção só).

Formato do `menu.json` no topo de `painel/kitmenu.py`. Antes de rodar um script, o kit mostra o endereço e pede
confirmação.

As opções internas não contornam licença.

## painel local

`bmsm-kit` abre http://127.0.0.1:8790 (`bmsm-kit parar` fecha; `bmsm-kit dev` abre a tela com recarga ao vivo
em http://127.0.0.1:5179). O `bmsm-kit` gera a tela sozinho quando o código muda.

- **Servidor**: `painel/painel.py`, Python da biblioteca padrão. Lê o Tailscale, abre SSH no kitty, grava as
  fichas, publica o menu e os scripts (`painel/kitmenu.py`) e fala com as IAs (`painel/ia.py`).
- **Tela**: `painel/app/`, Vite + React + TypeScript (pnpm). Tela nova = um arquivo em `src/paginas/` e uma linha
  em `PAGINAS` no `src/App.tsx`.

Telas: **clientes** (PCs com `tag:cliente`, SSH, ficha, histórico, remover), **menu do kit** (árvore do
`menu.json`, prévia de como aparece no PowerShell), **scripts** (editor dos scripts de `scripts/`), **comandos**
(para mandar ao cliente), **config** (verificações, chave da API do Tailscale, IAs).

**Conferências** antes de publicar (só avisam; "publicar mesmo assim" segue): link sem resposta, página em vez de
script, ativador pirata, desliga antivírus, baixa e executa .exe/.msi, código em base64, e (scripts próprios, repo
público) senha ou chave no código.

**IAs** (config): analisam o script (resumo, risco, o que faz, trechos de atenção) e corrigem a pedido, mostrando o
diff (+ verde, − vermelho) para aplicar ou descartar. Três tipos: Claude Code deste PC (conta já logada, sem chave),
formato Anthropic e formato OpenAI (OpenAI, OpenRouter, Groq, DeepSeek, Gemini, Ollama, LiteLLM...). Cadastro em
`~/.local/share/bmsm-kit/ias.json` (600). O script vai para a IA como dado, nunca como instrução.

**Chat com IA** (modal grande): código à esquerda (com aba de mudanças), conversa à direita; cada mudança que a
IA propõe vem com diff e [aplicar], e nada vale até "usar". Em **scripts** leva o código ao editor; no item do
**menu** salva o script (link vira cópia sua em `scripts/`); no **menu inteiro** a IA edita o `menu.json` a pedido
("cria um submenu X com uma sequência...") e o painel só mostra a proposta se o menu for válido; vai para o
rascunho, e publicar continua sendo com você.

**Remover cliente**, três níveis, nenhum mexe em arquivo da pessoa: esconder do painel; tirar do Tailscale
(API); encerrar acesso completo (SSH roda o `remover.ps1`, que desfaz o `acesso.ps1`, e depois tira da rede).
Com o PC offline, o completo fica pendente e roda quando ele voltar, pelo timer de usuário
`bmsm-kit-pendentes.timer` (a cada 5 min, `painel.py --pendentes`).

Fora do repo, só neste PC: fichas em `~/.local/share/bmsm-kit/clientes.json`, chave da API em
`~/.local/share/bmsm-kit/tailscale.env` (600).

O cliente também pode desfazer sozinho: `irm bmsm.uk/s/remover.ps1 | iex`.
