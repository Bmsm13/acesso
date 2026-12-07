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

Menu com: acesso remoto (abre o `acesso.ps1`), WinUtil do Chris Titus (baixado na hora do
endereço oficial), diagnóstico (disco, SMART, RAM, bateria, inicialização — salva .txt na Área de
Trabalho), limpeza segura (temporários, Windows Update; lixeira só com confirmação à parte),
licença (estado do Windows/Office, chave OEM da placa ou chave comprada) e reparos (DISM/SFC,
rede, fila de impressão, chkdsk, ponto de restauração).

Não tem ativador: nada aqui contorna licença.
