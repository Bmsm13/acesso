#!/bin/sh
# Acesso remoto para manutencao em Linux (SSH + Tailscale) - mesmo caminho do acesso.ps1
# Uso: abrir o terminal e colar:
#   curl -fsSL bmsm.uk/s/acesso.sh | sudo sh
# O que faz: liga o servidor SSH, autoriza a chave PUBLICA do PC bmsm, pede acesso com um
# codigo (aprovado no painel ou no Telegram), entra no Tailscale e avisa que esta pronto.
# Funciona em Debian/Ubuntu/antiX/Mint/Fedora/Arch, com ou sem systemd (inclusive pendrive live).

CHAVE='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBUavSCfRU3ctZ8Dzk0mVE/JccplZnOJz8s3+UGEnkHg bmsm@pc'
AVISO='https://bmsm.uk/aviso'
TESTE="${ACESSO_TESTE:-0}"   # teste automatico: 1 = so SSH + informacoes; 2 = tambem sobe o Tailscale (sem pedido/aviso)

passo() { printf '\n\033[36m===== %s =====\033[0m\n' "$1"; }
ok()    { printf '\033[32m%s\033[0m\n' "$1"; }
aviso() { printf '\033[33m%s\033[0m\n' "$1"; }
falha() { printf '\033[31mERRO: %s\033[0m\nTire uma foto desta tela e mande.\n' "$1"; exit 1; }
tem()   { command -v "$1" >/dev/null 2>&1; }

if [ "$(id -u)" != 0 ]; then
    aviso 'Precisa de administrador. Rode assim (vai pedir a senha do usuario):'
    echo '  curl -fsSL bmsm.uk/s/acesso.sh | sudo sh'
    exit 1
fi

# quem esta usando o PC (o sudo guarda em SUDO_USER)
USUARIO="${SUDO_USER:-}"
[ -z "$USUARIO" ] || [ "$USUARIO" = root ] && USUARIO="$(logname 2>/dev/null || echo root)"
CASA="$(getent passwd "$USUARIO" | cut -d: -f6)"; [ -n "$CASA" ] || CASA=/root
PC="$(hostname 2>/dev/null || cat /etc/hostname)"

instalar() {   # instalar <pacote-debian> <pacote-fedora/arch>
    if tem apt-get; then
        apt-get update -qq >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$1" >/dev/null
    elif tem dnf; then dnf install -y -q "$2" >/dev/null
    elif tem pacman; then pacman -Sy --noconfirm --needed "$2" >/dev/null
    elif tem zypper; then zypper -q install -y "$2" >/dev/null
    else return 1; fi
}
servico() {    # servico <nome...>: liga e deixa ligado no boot, com ou sem systemd
    for s in "$@"; do
        if tem systemctl && [ -d /run/systemd/system ]; then
            systemctl enable --now "$s" >/dev/null 2>&1 && return 0
        else
            tem update-rc.d && update-rc.d "$s" defaults >/dev/null 2>&1
            tem service && service "$s" start >/dev/null 2>&1 && return 0
            [ -x "/etc/init.d/$s" ] && "/etc/init.d/$s" start >/dev/null 2>&1 && return 0
        fi
    done
    return 1
}
baixar() { if tem curl; then curl -fsSL "$@"; else wget -qO- "$@"; fi; }
jstr() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\000-\037'; }   # texto seguro para JSON
avisar() {    # avisar '<json>'
    if tem curl; then curl -fsS -m 20 -X POST -H 'Content-Type: application/json' --data-binary "$1" "$AVISO" >/dev/null
    else wget -qO- -T 20 --header='Content-Type: application/json' --post-data="$1" "$AVISO" >/dev/null; fi
}

# ---------------------------------------------------------------- 1
passo '1/4  Ligando o servidor SSH'
tem curl || tem wget || instalar curl curl || falha 'sem curl nem wget.'
if ! [ -x /usr/sbin/sshd ] && ! tem sshd; then
    echo 'Instalando o servidor SSH...'
    instalar openssh-server openssh || falha 'o SSH nao instalou.'
fi
[ -f /etc/ssh/ssh_host_ed25519_key ] || ssh-keygen -A >/dev/null 2>&1
servico ssh sshd || falha 'o SSH nao ligou.'
ok 'SSH ligado.'

# ---------------------------------------------------------------- 2
passo '2/4  Autorizando a chave do PC bmsm'
mkdir -p "$CASA/.ssh"
touch "$CASA/.ssh/authorized_keys"
grep -qF "$CHAVE" "$CASA/.ssh/authorized_keys" || echo "$CHAVE" >> "$CASA/.ssh/authorized_keys"
chmod 700 "$CASA/.ssh"; chmod 600 "$CASA/.ssh/authorized_keys"
chown -R "$USUARIO:" "$CASA/.ssh" 2>/dev/null
ADMIN=NAO; id -nG "$USUARIO" 2>/dev/null | grep -qwE 'sudo|wheel|admin' && ADMIN=sim
tem sudo && sudo -n -l -U "$USUARIO" 2>/dev/null | grep -q '(ALL' && ADMIN=sim
[ "$USUARIO" = root ] && ADMIN=sim
ok "Chave autorizada para $USUARIO (administrador: $ADMIN)."

# Informacoes do PC para a manutencao (nada pessoal: sem arquivos, senhas ou historico)
info() {
    s=''
    add() { [ -n "$2" ] && s="$s${s:+,}\"$1\":\"$(jstr "$2")\""; }
    dmi() { cat "/sys/class/dmi/id/$1" 2>/dev/null | tr -s ' '; }
    add 'Usuario' "$USUARIO"
    add 'Administrador' "$ADMIN"
    add 'Modelo' "$(echo "$(dmi sys_vendor) $(dmi product_name)" | sed 's/^ *//; s/ *$//')"
    add 'Serie' "$(dmi product_serial)"
    add 'Sistema' "$(. /etc/os-release 2>/dev/null; echo "${PRETTY_NAME:-Linux}") (kernel $(uname -r), $(uname -m))"
    grep -q 'boot=live\|antiX=\|toram' /proc/cmdline 2>/dev/null && add 'Modo' 'rodando do pendrive (live), nao instalado'
    add 'Processador' "$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | tr -s ' ' | sed 's/^ //')"
    add 'RAM' "$(awk '/MemTotal/ {printf "%.1f GB", $2/1048576}' /proc/meminfo)"
    add 'Disco /' "$(df -h / 2>/dev/null | awk 'NR==2 {print $4" livres de "$2" ("$5" usado)"}')"
    add 'Discos' "$(lsblk -dno NAME,SIZE,ROTA,MODEL 2>/dev/null | grep -v '^loop\|^zram\|^sr' | awk '{t=($3==1)?"HD":"SSD"; n=$1; $1=$2=$3=""; printf "%s%s %s %s", (NR>1?", ":""), n, t, $0}' | tr -s ' ')"
    for b in /sys/class/power_supply/BAT*; do
        [ -d "$b" ] || continue
        f=$(cat "$b/energy_full" 2>/dev/null || cat "$b/charge_full" 2>/dev/null)
        p=$(cat "$b/energy_full_design" 2>/dev/null || cat "$b/charge_full_design" 2>/dev/null)
        c=$(cat "$b/cycle_count" 2>/dev/null)
        [ -n "$f" ] && [ -n "$p" ] && [ "$p" -gt 0 ] && add 'Bateria' "$((100 * f / p))% da capacidade original${c:+, $c ciclos}"
        break
    done
    add 'Ligado ha' "$(awk '{d=int($1/86400); h=int($1/3600); if (d>=1) print d" dias"; else print h" h"}' /proc/uptime)"
    printf '{%s}' "$s"
}
if [ "$TESTE" != 0 ]; then passo 'TESTE: informacoes coletadas'; info; echo; [ "$TESTE" = 1 ] && exit 0; fi

# ---------------------------------------------------------------- 3
passo '3/4  Instalando o Tailscale'
TS="$(command -v tailscale 2>/dev/null)"
if [ -n "$TS" ]; then
    echo 'Tailscale ja instalado.'
else
    # programa oficial, sem instalar pacote: funciona em qualquer distro e no pendrive live
    case "$(uname -m)" in
        x86_64) A=amd64 ;; i?86) A=386 ;; aarch64) A=arm64 ;; armv*) A=arm ;;
        *) falha "processador $(uname -m) nao suportado." ;;
    esac
    echo "Baixando o Tailscale ($A)..."
    T=$(mktemp -d) || falha 'sem pasta temporaria.'
    baixar "https://pkgs.tailscale.com/stable/tailscale_latest_$A.tgz" | tar -xz -C "$T" || falha 'download do Tailscale falhou.'
    install -m 755 "$T"/tailscale_*/tailscale "$T"/tailscale_*/tailscaled /usr/local/bin/ || falha 'o Tailscale nao instalou.'
    rm -rf "$T"
    TS=/usr/local/bin/tailscale
fi
# o servico: o do sistema se existir; se nao, sobe na mao (pendrive live / sem systemd)
no_ar() { "$TS" status --json >/dev/null 2>&1; }   # o servico responde (mesmo deslogado)
if ! no_ar; then
    servico tailscaled 2>/dev/null
    sleep 2
    if ! no_ar; then
        mkdir -p /var/lib/tailscale /var/run/tailscale
        setsid nohup "$(dirname "$TS")/tailscaled" --no-logs-no-support \
            --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock \
            >/var/log/tailscaled.log 2>&1 < /dev/null &
    fi
    i=0; while [ $i -lt 20 ] && ! no_ar; do sleep 1; i=$((i+1)); done
fi
no_ar || falha 'o servico do Tailscale nao subiu.'
ok 'Tailscale pronto.'
if [ "$TESTE" = 2 ]; then echo "TESTE: estado do Tailscale = $("$TS" status --json | grep -m1 BackendState)"; exit 0; fi

# ---------------------------------------------------------------- 4
passo '4/4  Conectando o Tailscale'
estado() { "$TS" status --json 2>/dev/null | grep -m1 '"BackendState"' | sed 's/.*: *"\([A-Za-z]*\)".*/\1/'; }
if [ "$(estado)" != Running ]; then
    # sem site: pede aprovacao com um codigo secreto e espera. Aprovado (painel ou Telegram),
    # o bmsm.uk entrega uma chave do Tailscale de UM uso, so com tag:cliente, e o PC entra sozinho.
    CODIGO=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
    avisar "{\"tipo\":\"pedido\",\"pc\":\"$(jstr "$PC")\",\"usuario\":\"$(jstr "$USUARIO")\",\"codigo\":\"$CODIGO\"}" \
        || falha 'nao consegui mandar o pedido (sem internet?).'
    ok 'Pedido de acesso ENVIADO. Aguardando a aprovacao (ate 15 minutos)...'
    echo '(Quem faz a manutencao aprova no painel ou no Telegram. Nao precisa fazer nada aqui.)'
    CH=''; n=0
    while [ $n -lt 300 ]; do
        sleep 3; n=$((n+1))
        r=$(if tem curl; then curl -fsS -m 15 -H "x-pedido: $CODIGO" "$AVISO"; else wget -qO- -T 15 --header="x-pedido: $CODIGO" "$AVISO"; fi 2>/dev/null) || continue
        case "$r" in
            *'"recusado"'*) falha 'o pedido de acesso foi recusado.' ;;
            *'"aprovado"'*) CH=$(printf '%s' "$r" | sed -n 's/.*"chave" *: *"\([^"]*\)".*/\1/p'); [ -n "$CH" ] && break ;;
        esac
        [ $((n % 20)) -eq 0 ] && printf '\033[90m  aguardando... %s min\033[0m\n' $((n * 3 / 60))
    done
    if [ -z "$CH" ]; then
        avisar "{\"tipo\":\"erro\",\"pc\":\"$(jstr "$PC")\",\"usuario\":\"$(jstr "$USUARIO")\",\"msg\":\"pedido de acesso (Linux) nao foi aprovado em 15 min\"}"
        falha 'o acesso nao foi aprovado em 15 minutos. Rode o comando de novo.'
    fi
    ok 'Aprovado! Entrando na rede...'
    "$TS" up --reset --advertise-tags=tag:cliente --authkey="$CH" || falha 'aprovado, mas o Tailscale nao conectou. Rode o comando de novo.'
    CH=''
    i=0; while [ $i -lt 30 ] && [ "$(estado)" != Running ]; do sleep 2; i=$((i+1)); done
    [ "$(estado)" = Running ] || falha 'aprovado, mas o Tailscale nao conectou. Rode o comando de novo.'
else
    echo 'Tailscale ja estava conectado.'
fi

IP=$("$TS" ip -4 2>/dev/null | head -1)
HOSTKEY=$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub 2>/dev/null)
avisar "{\"tipo\":\"pronto\",\"pc\":\"$(jstr "$PC")\",\"usuario\":\"$(jstr "$USUARIO")\",\"ip\":\"$IP\",\"info\":$(info),\"hostkey\":\"$HOSTKEY\"}" \
    || aviso 'Conectado, mas nao consegui avisar. Mande o IP abaixo.'

echo
ok '================ PRONTO ================'
echo "IP Tailscale: $IP"
echo "Usuario:      $USUARIO"
echo "Nome do PC:   $PC"
grep -q 'boot=live\|antiX=' /proc/cmdline 2>/dev/null && aviso 'Pendrive live: ao desligar, o acesso some (rode de novo no proximo boot).'
echo 'Pode fechar esta janela.'
ok '========================================'
