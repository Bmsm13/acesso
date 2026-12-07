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

`bmsm-kit` abre http://127.0.0.1:8790 (`bmsm-kit parar` fecha). Três telas:

- **Clientes**: PCs com `tag:cliente` no Tailscale deste PC, online/offline, abrir SSH no kitty, ficha
  (apelido, usuário do Windows, telefone, notas) e histórico. A ficha fica **só neste PC**, em
  `~/.local/share/bmsm-kit/clientes.json` — o repo é público. O usuário vem do `~/.ssh/config` quando já existe lá.
- **Ferramentas**: comandos para copiar e mandar ao cliente, e a lista de terceiros (opção 6 do kit).
- **Configurações**: Tailscale, `bmsm.uk`, repositório, teste no Windows e chave SSH.

Python da biblioteca padrão + HTML/CSS/JS puro em `painel/web/`, sem build.
