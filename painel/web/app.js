'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------ comum
let timerAviso;
function aviso(texto, erro = false) {
  const a = $('#aviso');
  a.textContent = texto;
  a.className = 'vis' + (erro ? ' erro' : '');
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => (a.className = ''), erro ? 6000 : 3000);
}
async function pegar(rota) {
  const r = await fetch(rota);
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro || 'erro');
  return j;
}
async function enviar(rota, dados) {
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro || 'erro');
  return j;
}
function quando(iso) {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'há 1 dia' : `há ${d} dias`;
}
async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); aviso('Copiado.'); }
  catch { aviso('Não consegui copiar.', true); }
}

// ------------------------------------------------------------ navegacao
const carregadas = {};
function mostrar() {
  const [pag, sel] = (location.hash || '#clientes').slice(1).split('/');   // #clientes/<id> abre a ficha
  if (sel) selecionado = sel;
  document.querySelectorAll('.pag').forEach(s => (s.hidden = s.id !== 'pag-' + pag));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('ativo', a.dataset.pag === pag));
  if (!carregadas[pag]) { carregadas[pag] = true; ({ clientes: carregarClientes, ferramentas: carregarFerramentas, config: carregarConfig })[pag]?.(); }
}
window.addEventListener('hashchange', mostrar);

// ------------------------------------------------------------ clientes
let lista = [];
let selecionado = null;

async function carregarClientes() {
  const tb = $('#tabela-clientes tbody');
  try {
    lista = await pegar('/api/clientes');
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="5" class="mudo">${esc(e.message)}</td></tr>`;
    return;
  }
  $('#cont-clientes').textContent = lista.filter(c => c.online).length + '/' + lista.length;
  if (!lista.length) {
    tb.innerHTML = '<tr><td colspan="5" class="mudo">Nenhum PC com tag:cliente no Tailscale.</td></tr>';
    return;
  }
  tb.innerHTML = lista.map(c => `
    <tr data-id="${esc(c.id)}" class="${c.id === selecionado ? 'sel' : ''}">
      <td><span class="estado ${c.online ? 'on' : ''}">${c.online ? 'online' : 'offline'}</span></td>
      <td>${esc(c.apelido || c.host)}${c.apelido ? `<div class="mudo">${esc(c.host)}</div>` : ''}</td>
      <td>${c.usuario ? esc(c.usuario) : '<span class="mudo">sem usuário</span>'}</td>
      <td class="mono">${esc(c.ip)}</td>
      <td class="mudo">${c.online ? 'agora' : esc(quando(c.visto))}</td>
    </tr>`).join('');
  if (selecionado) ficha(selecionado);
}

$('#tabela-clientes tbody').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  selecionado = tr.dataset.id;
  history.replaceState(null, '', '#clientes/' + selecionado);
  document.querySelectorAll('#tabela-clientes tr').forEach(t => t.classList.toggle('sel', t === tr));
  ficha(selecionado);
});
$('#atualizar-clientes').onclick = () => carregarClientes().then(() => aviso('Lista atualizada.'));

function ficha(id) {
  const c = lista.find(x => x.id === id);
  const d = $('#detalhe');
  if (!c) { d.innerHTML = '<p class="vazio">Escolha um cliente na lista.</p>'; return; }
  const ssh = c.usuario ? `ssh ${c.usuario}@${c.ip}` : '';
  d.innerHTML = `
    <div class="cab">
      <div><h2>${esc(c.apelido || c.host)}</h2><span class="estado ${c.online ? 'on' : ''}">${c.online ? 'online' : 'offline, visto ' + esc(quando(c.visto))}</span></div>
      <div class="botoes">
        <button class="pri" id="f-ssh" ${c.online && c.usuario ? '' : 'disabled'} title="${c.usuario ? '' : 'Preencha o usuário do Windows'}">Abrir SSH</button>
        <button id="f-copiar" ${ssh ? '' : 'disabled'}>Copiar comando</button>
      </div>
    </div>
    <dl class="dados">
      <dt>Nome no PC</dt><dd>${esc(c.host)}</dd>
      <dt>IP</dt><dd class="mono">${esc(c.ip)}</dd>
      <dt>Endereço</dt><dd class="mono">${esc(c.dns)}</dd>
      <dt>Sistema</dt><dd>${esc(c.os)}</dd>
    </dl>
    <div class="form">
      <div class="lado">
        <label>Apelido<input id="f-apelido" value="${esc(c.apelido)}" placeholder="${esc(c.host)}"></label>
        <label>Usuário do Windows<input id="f-usuario" value="${esc(c.usuario)}" placeholder="para o SSH"></label>
      </div>
      <label>Telefone<input id="f-telefone" value="${esc(c.telefone)}"></label>
      <label>Notas<textarea id="f-notas">${esc(c.notas)}</textarea></label>
      <div class="botoes"><button id="f-salvar">Salvar ficha</button></div>
    </div>
    <h3>Histórico</h3>
    <div class="nova-nota"><input id="f-nota" placeholder="O que foi feito (ex.: limpeza, troca de SSD)"><button id="f-anotar">Anotar</button></div>
    <ul class="hist">${(c.historico || []).map(h => `<li><span class="quando">${esc(h.quando)}</span><span>${esc(h.texto)}</span></li>`).join('') || '<li class="mudo" style="display:block">Nada anotado ainda.</li>'}</ul>`;

  $('#f-ssh').onclick = async () => {
    try { aviso((await enviar('/api/clientes/ssh', { id })).msg); } catch (e) { aviso(e.message, true); }
  };
  $('#f-copiar').onclick = () => copiar(ssh);
  $('#f-salvar').onclick = async () => {
    try {
      const r = await enviar('/api/clientes/ficha', {
        id, apelido: $('#f-apelido').value, usuario: $('#f-usuario').value,
        telefone: $('#f-telefone').value, notas: $('#f-notas').value,
      });
      aviso(r.msg); carregarClientes();
    } catch (e) { aviso(e.message, true); }
  };
  const anotar = async () => {
    try { aviso((await enviar('/api/clientes/historico', { id, texto: $('#f-nota').value })).msg); carregarClientes(); }
    catch (e) { aviso(e.message, true); }
  };
  $('#f-anotar').onclick = anotar;
  $('#f-nota').onkeydown = e => { if (e.key === 'Enter') anotar(); };
}

// ------------------------------------------------------------ ferramentas
const COMANDOS = [
  ['Kit de manutenção', 'irm bmsm.uk/s/kit.ps1 | iex'],
  ['Só o acesso remoto', 'irm bmsm.uk/s/acesso.ps1 | iex'],
  ['Acesso com dois cliques', 'https://bmsm.uk/s/acesso.exe'],
];

function carregarFerramentas() {
  $('#comandos').innerHTML = COMANDOS.map(([nome, cmd]) =>
    `<div class="cmd"><b>${esc(nome)}</b><code>${esc(cmd)}</code><button class="mini" data-c="${esc(cmd)}">Copiar</button></div>`).join('');
  carregarTerceiros();
}
$('#comandos').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) copiar(b.dataset.c); });

function desenharTerceiros(itens) {
  const tb = $('#tabela-terceiros tbody');
  if (!itens.length) { tb.innerHTML = '<tr><td colspan="4" class="mudo">Lista vazia.</td></tr>'; return; }
  tb.innerHTML = itens.map((it, i) => `
    <tr>
      <td class="n mono">${i + 1}</td>
      <td>${esc(it.nome)}<div class="mudo">${esc(it.desc)}</div></td>
      <td class="url mono mudo" title="${esc(it.url)}">${esc(it.url)}</td>
      <td class="acoes">
        <button class="mini" data-m="${i}" data-p="${i - 1}" ${i ? '' : 'disabled'} title="Subir">Subir</button>
        <button class="mini" data-m="${i}" data-p="${i + 1}" ${i < itens.length - 1 ? '' : 'disabled'} title="Descer">Descer</button>
        <button class="mini perigo" data-r="${i}" data-n="${esc(it.nome)}">Remover</button>
      </td>
    </tr>`).join('');
}
async function carregarTerceiros() {
  try { desenharTerceiros(await pegar('/api/terceiros')); } catch (e) { aviso(e.message, true); }
}
$('#tabela-terceiros tbody').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  try {
    let r;
    if (b.dataset.r !== undefined) {
      if (!confirm(`Remover "${b.dataset.n}" do kit?`)) return;
      aviso('Publicando...');
      r = await enviar('/api/terceiros/remover', { i: +b.dataset.r });
    } else {
      aviso('Publicando...');
      r = await enviar('/api/terceiros/mover', { i: +b.dataset.m, para: +b.dataset.p });
    }
    desenharTerceiros(r.lista); aviso(r.msg);
  } catch (err) { aviso(err.message, true); }
});
// colou o link: descobre o script, o nome e a descricao e preenche o que estiver vazio
let ultimoResolvido = '';
async function resolverLink() {
  const v = $('#t-url').value.trim(), info = $('#t-resolvido');
  if (!v || v === ultimoResolvido) return;
  ultimoResolvido = v;
  info.hidden = false; info.className = 'resolvido'; info.textContent = 'Procurando o script...';
  try {
    const r = await enviar('/api/terceiros/resolver', { url: v });
    if ($('#t-url').value.trim() !== v) return;
    if (!$('#t-nome').value) $('#t-nome').value = r.nome;
    if (!$('#t-desc').value) $('#t-desc').value = r.desc;
    info.innerHTML = `Script: <code>${esc(r.url)}</code>${r.origem ? ' <span>(' + esc(r.origem) + ')</span>' : ''}`;
  } catch (e) { info.className = 'resolvido erro'; info.textContent = e.message; }
}
$('#t-url').addEventListener('paste', () => setTimeout(resolverLink, 0));
$('#t-url').addEventListener('change', resolverLink);
$('#t-url').addEventListener('input', () => { if (!$('#t-url').value.trim()) { $('#t-resolvido').hidden = true; ultimoResolvido = ''; } });

$('#t-ver').onclick = async () => {
  const p = $('#t-previa');
  aviso('Baixando...');
  try {
    const j = await enviar('/api/terceiros/ver', { url: $('#t-url').value });
    p.hidden = false; p.textContent = j.texto || '(vazio)';
    aviso(j.ok ? 'Leia antes: o script roda como administrador no PC do cliente.' : j.aviso, !j.ok);
  } catch (e) { p.hidden = true; aviso(e.message, true); }
};
$('#t-add').onclick = async () => {
  const b = $('#t-add');
  b.disabled = true; aviso('Conferindo o link e publicando...');
  try {
    const j = await enviar('/api/terceiros/adicionar', { url: $('#t-url').value, nome: $('#t-nome').value, desc: $('#t-desc').value });
    desenharTerceiros(j.lista); aviso(j.msg);
    $('#t-url').value = $('#t-nome').value = $('#t-desc').value = '';
    $('#t-previa').hidden = true; $('#t-resolvido').hidden = true; ultimoResolvido = '';
  } catch (e) { aviso(e.message, true); }
  finally { b.disabled = false; }
};

// ------------------------------------------------------------ configuracoes
async function carregarConfig() {
  const tb = $('#tabela-config tbody');
  tb.innerHTML = '<tr><td colspan="2" class="mudo">Verificando...</td></tr>';
  try {
    const itens = await pegar('/api/config');
    tb.innerHTML = itens.map(i => `
      <tr><td><span class="estado ${i.ok ? 'ok' : 'ruim'}">${esc(i.nome)}</span></td>
          <td class="${i.nome.startsWith('Chave') || i.nome.startsWith('Fichas') ? 'mono' : ''}">${esc(i.valor)}</td></tr>`).join('');
  } catch (e) { tb.innerHTML = `<tr><td colspan="2">${esc(e.message)}</td></tr>`; }
}
$('#atualizar-config').onclick = carregarConfig;

mostrar();
if (location.hash !== '#clientes' && location.hash) carregarClientes(); // contador da lateral
