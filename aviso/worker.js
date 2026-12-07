// bmsm.uk/aviso -> Telegram (@cpxservidor_bot, grupo do Wesley)
// Recebe do acesso.ps1 o link de login do Tailscale e os dados do PC.
// Token do bot e ID do grupo ficam como "secret" no Worker, nunca no script publico.
// Guarda tambem o ultimo "pronto" de cada PC (usuario, modelo, disco...) num Durable Object, para o
// painel local (bmsm-kit) ler: GET bmsm.uk/aviso com "Authorization: Bearer <PAINEL_TOKEN>".
import { DurableObject } from 'cloudflare:workers';

const NOVENTA_DIAS = 90 * 86400 * 1000;
export class PCs extends DurableObject {
  async guardar(chave, dados) {
    await this.ctx.storage.put(chave, dados);
    // limpa quem nao aparece ha mais de 90 dias
    const todos = await this.ctx.storage.list();
    for (const [k, v] of todos) if (Date.now() - Date.parse(v.quando) > NOVENTA_DIAS) await this.ctx.storage.delete(k);
  }
  async todos() {
    return [...(await this.ctx.storage.list()).values()];
  }
  async apagar(chave) {
    await this.ctx.storage.delete(chave);
  }
}
const loja = env => env.PCS.get(env.PCS.idFromName('pcs'));

// compara sem vazar tempo
function igual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
const limpa = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

const tg = (env, metodo, corpo) => fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${metodo}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
});

function quando(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} dias`;
}

async function lista(env) {
  const r = await fetch('https://api.tailscale.com/api/v2/tailnet/-/devices', {
    headers: { authorization: `Bearer ${env.TS_API_KEY}` },
  });
  if (!r.ok) return `🔴 Tailscale respondeu ${r.status}. A chave da API venceu? Gere outra em login.tailscale.com/admin/settings/keys`;
  const { devices } = await r.json();
  devices.sort((a, b) => (b.connectedToControl - a.connectedToControl) || a.hostname.localeCompare(b.hostname));
  const linhas = devices.map(d => {
    const ip = (d.addresses || []).find(a => a.includes('.')) || '';
    const sit = d.connectedToControl ? '🟢 online' : `🔴 offline há ${quando(d.lastSeen)}`;
    return `${d.connectedToControl ? '🟢' : '🔴'} ${d.hostname} (${d.os})\n    ${ip} · ${sit.replace(/^\S+ /, '')}`;
  });
  const on = devices.filter(d => d.connectedToControl).length;
  return `📋 Aparelhos no Tailscale: ${on} online de ${devices.length}\n\n${linhas.join('\n')}`;
}

// De onde veio o pedido (a Cloudflare informa sem custo)
function origem(req) {
  const c = req.cf || {};
  const lugar = [c.city, c.regionCode || c.region, c.country].filter(Boolean).join('/');
  return `📍 ${lugar || '?'} · ${c.asOrganization || '?'} · ${req.headers.get('cf-connecting-ip') || '?'}`;
}

// Limite: no maximo LIMITE avisos por minuto por IP (contador no cache de cada datacenter)
const LIMITE = 5;
async function excedeu(req) {
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  const chave = new Request(`https://limite.invalid/${encodeURIComponent(ip)}/${Math.floor(Date.now() / 60000)}`);
  const atual = await caches.default.match(chave);
  const n = atual ? parseInt(await atual.text(), 10) + 1 : 1;
  await caches.default.put(chave, new Response(String(n), { headers: { 'cache-control': 'max-age=90' } }));
  return n > LIMITE;
}

// Telegram -> bmsm.uk/tg (webhook). Autenticado pelo cabecalho secreto que o Telegram manda.
async function telegram(req, env) {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== env.TG_WEBHOOK_SECRET) return new Response('nao\n', { status: 403 });
  const u = await req.json().catch(() => ({}));
  const m = u.message;
  if (!m || !m.text) return new Response('ok');
  const permitidos = String(env.TELEGRAM_PERMITIDOS || '').split(',');
  if (!permitidos.includes(String(m.chat.id))) return new Response('ok');
  const cmd = m.text.trim().split(/[\s@]/)[0].toLowerCase();
  let texto = null;
  if (cmd === '/lista') texto = await lista(env);
  else if (cmd === '/start' || cmd === '/ajuda') texto = 'Comandos:\n/lista — aparelhos no Tailscale (online/offline)';
  if (texto) await tg(env, 'sendMessage', { chat_id: m.chat.id, text: texto, disable_web_page_preview: true });
  return new Response('ok');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/tg' && req.method === 'POST') return telegram(req, env);
    if ((req.method === 'GET' || req.method === 'DELETE') && req.headers.get('authorization')) {
      if (!igual(req.headers.get('authorization'), `Bearer ${env.PAINEL_TOKEN}`)) return new Response('nao\n', { status: 403 });
      // a chave vai no corpo/cabecalho: a rota bmsm.uk/aviso nao casa com ?query (da 522)
      if (req.method === 'DELETE') {   // o painel apaga um registro (ex.: relatorio velho)
        const chave = String((await req.json().catch(() => ({}))).chave || '');
        if (chave.startsWith('r2:relatorios/')) { await env.RELATORIOS.delete(chave.slice(3)); return new Response('apagado\n'); }
        if (!/^(rel|login|ip):/.test(chave)) return new Response('chave invalida\n', { status: 400 });
        await loja(env).apagar(chave);
        return new Response('apagado\n');
      }
      const um = req.headers.get('x-chave') || '';
      if (um.startsWith('r2:relatorios/')) {   // texto de um relatorio
        const o = await env.RELATORIOS.get(um.slice(3));
        return o ? new Response(o.body, { headers: { 'content-type': 'text/plain; charset=utf-8' } }) : new Response('nao achei\n', { status: 404 });
      }
      // lista: pedidos e PCs prontos (Durable Object) + relatorios (R2, sem o texto)
      const rels = [];
      let cur;
      do {
        const l = await env.RELATORIOS.list({ prefix: 'relatorios/', cursor: cur, include: ['customMetadata'] });
        for (const o of l.objects) rels.push({ tipo: 'relatorio', chave: `r2:${o.key}`, tamanho: o.size, ...(o.customMetadata || {}) });
        cur = l.truncated ? l.cursor : undefined;
      } while (cur);
      return Response.json([...(await loja(env).todos()), ...rels]);
    }
    if (req.method !== 'POST') return new Response('ok\n');
    if (await excedeu(req)) return new Response('muitos pedidos, espere 1 minuto\n', { status: 429 });
    let d;
    try { d = await req.json(); } catch { return new Response('json invalido\n', { status: 400 }); }

    const pc = limpa(d.pc, 60), usuario = limpa(d.usuario, 80);

    // relatorio do diagnostico do kit: so guarda (o painel local le); nao vai para o Telegram
    if (d.tipo === 'relatorio') {
      const texto = String(d.texto ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, 60000);
      if (!pc || !texto) return new Response('relatorio vazio\n', { status: 400 });
      const quando = new Date().toISOString();
      // um arquivo por relatorio no R2 privado bmsm-relatorios: relatorios/<PC>/<data>.txt
      const nomePc = pc.replace(/[^A-Za-z0-9._-]/g, '_');
      await env.RELATORIOS.put(`relatorios/${nomePc}/${quando}.txt`, texto, {
        httpMetadata: { contentType: 'text/plain; charset=utf-8' },
        customMetadata: { pc, usuario: usuario.split('\\').pop(), quando },
      });
      return new Response('guardado\n');
    }
    let texto, botao = null;

    if (d.tipo === 'login') {
      const link = String(d.link || '');
      if (!/^https:\/\/login\.tailscale\.com\/a\/[A-Za-z0-9]+$/.test(link))
        return new Response('link invalido\n', { status: 400 });
      texto = `🔑 ${pc} quer entrar no Tailscale\nUsuario: ${usuario}\n\nToque no botao e depois em Connect.`;
      // pedido pendente: o painel local mostra com [aprovar] ate o "pronto" chegar
      try { await loja(env).guardar(`login:${pc}`, { tipo: 'login', pc, usuario: usuario.split('\\').pop(), link, quando: new Date().toISOString() }); }
      catch (e) { console.log('guardar login falhou', e); }
      botao = { inline_keyboard: [[{ text: '✅ Aprovar acesso', url: link }]] };
    } else if (d.tipo === 'pronto') {
      const nome = usuario.split('\\').pop();
      const ip = limpa(d.ip, 40);
      const info = (d.info && typeof d.info === 'object') ? Object.entries(d.info).slice(0, 25)
        .map(([k, v]) => `${limpa(k, 30)}: ${limpa(v, 150)}`).join('\n') : '';
      const guardado = (d.info && typeof d.info === 'object') ? Object.fromEntries(Object.entries(d.info).slice(0, 25)
        .map(([k, v]) => [limpa(k, 30), limpa(v, 150)])) : {};
      // se guardar falhar, o aviso no Telegram sai do mesmo jeito
      try {
        await loja(env).guardar(`ip:${ip}`, { tipo: 'pronto', pc, usuario: nome, ip, info: guardado, quando: new Date().toISOString() });
        await loja(env).apagar(`login:${pc}`);
      }
      catch (e) { console.log('guardar falhou', e); }
      texto = `🟢 ${pc} conectado\nIP Tailscale: ${ip}\n\n${info || 'Usuario: ' + usuario}\n\nssh "${nome}@${ip}"`;
    } else if (d.tipo === 'erro') {
      texto = `🔴 ${pc}: ${limpa(d.msg, 300)}`;
    } else {
      return new Response('tipo invalido\n', { status: 400 });
    }

    texto += `\n\n${origem(req)}`;
    const corpo = { chat_id: env.TELEGRAM_CHAT, text: texto, disable_web_page_preview: true };
    if (botao) corpo.reply_markup = botao;
    const r = await tg(env, 'sendMessage', corpo);
    return new Response(r.ok ? 'enviado\n' : 'falhou\n', { status: r.ok ? 200 : 502 });
  },
};
