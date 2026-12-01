# acesso

Libera acesso remoto (SSH + Tailscale) num Windows para manutenção.

Abra o **PowerShell** e cole:

```powershell
irm https://raw.githubusercontent.com/Bmsm13/acesso/main/acesso.ps1 | iex
```

Clique em **Sim** quando o Windows pedir permissão. No fim aparece um link do
Tailscale: mande para quem vai fazer a manutenção aprovar. **Não** faça login
com a sua conta.

O script só contém uma chave SSH **pública**. Leia o `acesso.ps1` antes de rodar.
