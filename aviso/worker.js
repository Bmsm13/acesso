// bmsm.uk/aviso -> Telegram (@cpxservidor_bot, grupo do Wesley)
// Recebe do acesso.ps1 o link de login do Tailscale e os dados do PC.
// Token do bot e ID do grupo ficam como "secret" no Worker, nunca no script publico.
const limpa = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response('ok\n');
    let d;
    try { d = await req.json(); } catch { return new Response('json invalido\n', { status: 400 }); }

    const pc = limpa(d.pc, 60), usuario = limpa(d.usuario, 80);
    let texto, botao = null;

    if (d.tipo === 'login') {
      const link = String(d.link || '');
      if (!/^https:\/\/login\.tailscale\.com\/a\/[A-Za-z0-9]+$/.test(link))
        return new Response('link invalido\n', { status: 400 });
      texto = `🔑 ${pc} quer entrar no Tailscale\nUsuario: ${usuario}\n\nToque no botao e depois em Connect.`;
      botao = { inline_keyboard: [[{ text: '✅ Aprovar acesso', url: link }]] };
    } else if (d.tipo === 'pronto') {
      texto = `🟢 ${pc} conectado\nIP Tailscale: ${limpa(d.ip, 40)}\nUsuario: ${usuario}\n\nssh "${usuario.split('\\').pop()}@${limpa(d.ip, 40)}"`;
    } else if (d.tipo === 'erro') {
      texto = `🔴 ${pc}: ${limpa(d.msg, 300)}`;
    } else {
      return new Response('tipo invalido\n', { status: 400 });
    }

    const corpo = { chat_id: env.TELEGRAM_CHAT, text: texto, disable_web_page_preview: true };
    if (botao) corpo.reply_markup = botao;
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
    });
    return new Response(r.ok ? 'enviado\n' : 'falhou\n', { status: r.ok ? 200 : 502 });
  },
};
