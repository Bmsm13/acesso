# acesso

Libera acesso remoto (SSH + Tailscale) num Windows para manutenção.

Abra o **PowerShell** e cole:

```powershell
irm bmsm.uk/s/acesso.ps1 | iex
```

Clique em **Sim** quando o Windows pedir permissão. O pedido de acesso é enviado
sozinho para aprovação (via `bmsm.uk/aviso` → Telegram). **Não** faça login
com a sua conta.

O script só contém uma chave SSH **pública**. Leia o `acesso.ps1` antes de rodar.

## kit (menu de manutenção)

```powershell
irm bmsm.uk/s/kit.ps1 | iex
```

Menu só com o que é nosso: acesso remoto (roda o `acesso.ps1`), diagnóstico (disco, SMART, RAM, bateria, inicialização — salva .txt na Área de
Trabalho), limpeza segura (temporários, Windows Update; lixeira só com confirmação à parte),
licença (estado do Windows/Office, chave OEM da placa ou chave comprada) e reparos (DISM/SFC,
rede, fila de impressão, chkdsk, ponto de restauração). O que é de outros (WinUtil etc.) fica na opção 6.

Opção 6, **scripts de terceiros**: lista lida na hora de `terceiros.txt` (`Nome | o que faz | url`),
numerada na ordem do arquivo; pede confirmação e mostra a url antes de rodar como administrador.
Para acrescentar com tela: `bmsm-kit` (ou `python3 painel/painel.py`), que abre o painel local em http://127.0.0.1:8790 — colar o link, ver o script,
acrescentar, reordenar, remover; cada mudança já é publicada. Pelo terminal: `./terceiro.sh "Nome" "o que faz" "url"` (aceita o `irm ... | iex` inteiro).

Não tem ativador: nada aqui contorna licença.

## painel local

`bmsm-kit` abre http://127.0.0.1:8790 (`bmsm-kit parar` fecha; `bmsm-kit dev` abre a tela com recarga ao vivo
em http://127.0.0.1:5179). O `bmsm-kit` gera a tela sozinho quando o código muda.

- **Servidor**: `painel/painel.py`, Python da biblioteca padrão. Lê o Tailscale, abre SSH no kitty, grava as
  fichas e publica a lista de terceiros.
- **Tela**: `painel/app/`, Vite + React + TypeScript (pnpm). Tela nova = um arquivo em `src/paginas/` e uma linha
  em `PAGINAS` no `src/App.tsx`.

Telas: **clientes** (PCs com `tag:cliente`, SSH, ficha, histórico, remover), **ferramentas** (comandos para o
cliente e terceiros), **config** (verificações e a chave da API do Tailscale).

**Remover cliente**, três níveis, nenhum mexe em arquivo da pessoa: esconder do painel; tirar do Tailscale
(API); encerrar acesso completo (SSH roda o `remover.ps1`, que desfaz o `acesso.ps1`, e depois tira da rede).
Com o PC offline, o completo fica pendente e roda quando ele voltar, pelo timer de usuário
`bmsm-kit-pendentes.timer` (a cada 5 min, `painel.py --pendentes`).

Fora do repo, só neste PC: fichas em `~/.local/share/bmsm-kit/clientes.json`, chave da API em
`~/.local/share/bmsm-kit/tailscale.env` (600).

O cliente também pode desfazer sozinho: `irm bmsm.uk/s/remover.ps1 | iex`.
