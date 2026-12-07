import { useCallback, useEffect, useMemo, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao, useConsole } from '../console';
import { ChatIA, PainelIA } from '../ia';
import { TesteWindows } from '../teste';
import type { ItemMenu, MenuKit as Menu, Passo, Resolvido, ScriptProprio } from '../tipos';
import { Alertas, Botao, Cabecalho, Campo, Confirmar, Modal, Secao } from '../ui';

type Caminho = number[];   // indices ate o item: [2] = 3o da raiz, [5, 0] = 1o do submenu que e o 6o

const ROTULO: Record<ItemMenu['tipo'], string> = { interno: 'interno', script: 'script', submenu: 'submenu', sequencia: 'sequência' };
const INTERNO_TXT: Record<string, string> = {
  acesso: 'instala SSH + Tailscale e manda o pedido de acesso',
  diagnostico: 'disco, SMART, RAM, bateria, antivírus, inicialização',
  limpeza: 'temporários, Windows Update, lixeira com confirmação',
  licenca: 'estado do Windows/Office, chave OEM ou comprada',
  reparos: 'DISM/SFC, rede, impressora, chkdsk, ponto de restauração',
  pi: 'instala sozinho (Node.js + Pi, sem perguntas) e abre o Pi como administrador, com o modelo grátis APIsFreeLLM',
  piremover: 'tira o Pi, as conversas dele e o Node.js que o kit pôs (uma pergunta só)',
};

const pegarItem = (m: Menu, c: Caminho): ItemMenu | null => {
  let lista = m.itens, it: ItemMenu | null = null;
  for (const i of c) { it = lista[i] ?? null; if (!it) return null; lista = it.itens ?? []; }
  return it;
};
const listaPai = (m: Menu, c: Caminho): ItemMenu[] => (c.length > 1 ? pegarItem(m, c.slice(0, -1))!.itens! : m.itens);

// caminho de um item (pela referencia) depois de mexer na arvore
const acharCaminho = (lista: ItemMenu[], alvo: ItemMenu, base: Caminho = []): Caminho | null => {
  for (let i = 0; i < lista.length; i++) {
    if (lista[i] === alvo) return [...base, i];
    const dentro = lista[i].itens && acharCaminho(lista[i].itens!, alvo, [...base, i]);
    if (dentro) return dentro;
  }
  return null;
};

export type Soltar = { c: Caminho; onde: 'antes' | 'depois' | 'dentro' };
// arrastar 'origem' para antes/depois de 'alvo' ou para dentro dele (submenu)
const prefixo = (a: Caminho, b: Caminho) => a.length <= b.length && a.every((v, i) => b[i] === v);

export default function MenuKit() {
  const acao = useAcao();
  const { log } = useConsole();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [original, setOriginal] = useState('');
  const [scripts, setScripts] = useState<ScriptProprio[]>([]);
  const [sel, setSel] = useState<Caminho | null>(null);
  const [alertas, setAlertas] = useState<string[] | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [descartar, setDescartar] = useState(false);
  const [chatMenu, setChatMenu] = useState(false);

  const carregar = useCallback(async () => {
    const r = await acao(() => pegar<{ menu: Menu; scripts: ScriptProprio[] }>('/api/menu'), () => '');
    if (r) { setMenu(r.menu); setOriginal(JSON.stringify(r.menu)); setScripts(r.scripts); }
  }, [acao]);
  useEffect(() => { carregar(); }, [carregar]);

  const sujo = menu !== null && JSON.stringify(menu) !== original;

  // toda mudanca passa por aqui: copia, altera, guarda
  const mexer = (f: (m: Menu) => void) => setMenu(m => { const c = structuredClone(m!); f(c); return c; });
  const mudarItem = (c: Caminho, campos: Partial<ItemMenu>) => mexer(m => Object.assign(pegarItem(m, c)!, campos));

  const mover = (c: Caminho, delta: number) => {
    const destino = c[c.length - 1] + delta;
    mexer(m => { const l = listaPai(m, c); if (destino < 0 || destino >= l.length) return; l.splice(destino, 0, l.splice(c[c.length - 1], 1)[0]); });
    setSel([...c.slice(0, -1), destino]);
  };

  const soltar = (origem: Caminho, s: Soltar) => {
    if (prefixo(origem, s.c)) return;   // nao cabe dentro de si mesmo
    let novoSel: Caminho | null = null;
    mexer(m => {
      const item = pegarItem(m, origem)!, alvo = pegarItem(m, s.c)!;
      listaPai(m, origem).splice(origem[origem.length - 1], 1);
      if (s.onde === 'dentro') (alvo.itens ??= []).push(item);
      else {
        const c = acharCaminho(m.itens, alvo)!;
        listaPai(m, c).splice(c[c.length - 1] + (s.onde === 'depois' ? 1 : 0), 0, item);
      }
      novoSel = acharCaminho(m.itens, item);
    });
    setTimeout(() => novoSel && setSel(novoSel));
  };

  const novo = (tipo: 'script' | 'submenu' | 'sequencia') => {
    const it: ItemMenu = tipo === 'script' ? { tipo, nome: 'novo script', desc: '', url: '', janela: false }
      : tipo === 'submenu' ? { tipo, nome: 'novo submenu', desc: '', itens: [] }
      : { tipo, nome: 'nova sequência', desc: '', passos: [] };
    // entra dentro do submenu selecionado; senao, logo abaixo do item selecionado; senao, no fim
    let dest: Caminho;
    const atual = sel && menu ? pegarItem(menu, sel) : null;
    if (atual?.tipo === 'submenu') dest = [...sel!, atual.itens!.length];
    else if (sel) dest = [...sel.slice(0, -1), sel[sel.length - 1] + 1];
    else dest = [menu!.itens.length];
    mexer(m => { const l = dest.length > 1 ? pegarItem(m, dest.slice(0, -1))!.itens! : m.itens; l.splice(dest[dest.length - 1], 0, it); });
    setSel(dest);
  };

  const tirar = (c: Caminho) => { mexer(m => { listaPai(m, c).splice(c[c.length - 1], 1); }); setSel(null); };

  const publicar = async (confirmado = false) => {
    setPublicando(true); setAlertas(null);
    try {
      const r = await enviar<{ msg: string; menu: Menu }>('/api/menu/publicar', { menu, confirmado });
      setOriginal(JSON.stringify(r.menu)); log(`menu do kit: ${r.msg}`);
    } catch (e) {
      const err = e as Error & { status?: number; dados?: { alertas?: string[] } };
      if (err.status === 409 && err.dados?.alertas) setAlertas(err.dados.alertas);
      else log(err.message, 'erro');
    }
    setPublicando(false);
  };

  if (!menu) return <Cabecalho comando="menu" descricao="carregando..." />;
  const atual = sel ? pegarItem(menu, sel) : null;

  return (
    <>
      <Cabecalho comando="menu --editar" descricao="o que aparece no irm bmsm.uk/s/kit.ps1 | iex">
        <Botao onClick={() => setChatMenu(true)}>chat com ia</Botao>
        {sujo && <span className="txt-alerta nao-publicado">alterações não publicadas</span>}
        <Botao disabled={!sujo} onClick={() => setDescartar(true)}>descartar</Botao>
        <Botao tipo="pri" disabled={!sujo || publicando} onClick={() => publicar()}>{publicando ? 'conferindo...' : 'publicar'}</Botao>
      </Cabecalho>

      <div className="dividido largo">
        <div>
          <div className="acoes topo-arvore">
            <Botao onClick={() => novo('script')}>+ link ou script</Botao>
            <Botao onClick={() => novo('submenu')}>+ submenu</Botao>
            <Botao onClick={() => novo('sequencia')}>+ sequência</Botao>
            <span className="mudo dica">arraste para mudar a ordem ou para dentro de um submenu · {atual?.tipo === 'submenu' ? `entra dentro de "${atual.nome}"` : sel ? 'entra abaixo do selecionado' : 'entra no fim'}</span>
          </div>
          <div className="arvore">
            <Ramo itens={menu.itens} base={[]} sel={sel} escolher={setSel} mover={mover} soltar={soltar} />
          </div>

          <Secao titulo="como aparece no kit">
            <PreVisualizacao itens={atual?.tipo === 'submenu' ? atual.itens! : sel && sel.length > 1 ? listaPai(menu, sel) : menu.itens}
              titulo={atual?.tipo === 'submenu' ? atual.nome : sel && sel.length > 1 ? pegarItem(menu, sel.slice(0, -1))!.nome : 'Kit de manutencao'}
              raiz={!(atual?.tipo === 'submenu') && !(sel && sel.length > 1)} />
          </Secao>
        </div>

        {atual && sel ? (
          <Editor key={sel.join('.')} it={atual} scripts={scripts} mudar={c => mudarItem(sel, c)} tirar={() => tirar(sel)} />
        ) : <div className="ficha vazia">escolha um item da árvore para editar, ou use + link ou script / + submenu / + sequência</div>}
      </div>

      <Modal titulo="pontos de atenção" aberto={alertas !== null} fechar={() => setAlertas(null)}>
        {alertas && <Alertas lista={alertas} />}
        <p className="mudo">Isto é só um aviso. A decisão de publicar é sua.</p>
        <div className="acoes">
          <Botao onClick={() => setAlertas(null)}>cancelar</Botao>
          <Botao tipo="perigo" onClick={() => publicar(true)}>publicar mesmo assim</Botao>
        </div>
      </Modal>
      <ChatIA aberto={chatMenu} fechar={() => setChatMenu(false)} titulo="menu do kit" modo="menu" botaoUsar="usar no rascunho"
        carregar={async () => JSON.stringify(menu, null, 2)}
        usar={async codigo => { setMenu(JSON.parse(codigo)); setSel(null); log('menu do chat no rascunho: confira a árvore e publique', 'info'); }} />
      <Confirmar aberto={descartar} titulo="descartar alterações" botao="descartar"
        texto="Voltar ao menu que está publicado? O que você mudou aqui se perde."
        nao={() => setDescartar(false)} sim={() => { setDescartar(false); setMenu(JSON.parse(original)); setSel(null); }} />
    </>
  );
}

// ------------------------------------------------------------ arvore
let arrastado: Caminho | null = null;   // o que esta sendo arrastado na arvore (um so por vez)

function Ramo({ itens, base, sel, escolher, mover, soltar }: {
  itens: ItemMenu[]; base: Caminho; sel: Caminho | null; escolher: (c: Caminho) => void; mover: (c: Caminho, d: number) => void;
  soltar: (origem: Caminho, s: Soltar) => void;
}) {
  const [marca, setMarca] = useState<Soltar | null>(null);
  // em cima: antes; embaixo: depois; no meio de um submenu: dentro
  const onde = (e: React.DragEvent, it: ItemMenu): Soltar['onde'] => {
    const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    if (it.tipo === 'submenu' && y > 0.25 && y < 0.75) return 'dentro';
    return y < 0.5 ? 'antes' : 'depois';
  };
  let n = 0;
  return (
    <ul>
      {itens.map((it, i) => {
        const c = [...base, i];
        const num = it.oculto ? '-' : String(++n);
        const ativo = sel?.join('.') === c.join('.');
        const extra = it.tipo === 'interno' ? [(it.antes?.length ?? 0) && `${it.antes!.length} antes`, (it.depois?.length ?? 0) && `${it.depois!.length} depois`].filter(Boolean).join(', ')
          : it.tipo === 'sequencia' ? `${it.passos?.length ?? 0} passos` : it.tipo === 'submenu' ? `${it.itens?.length ?? 0} itens` : it.janela ? 'outra janela' : '';
        return (
          <li key={i}>
            <div className={`no ${ativo ? 'sel' : ''} ${it.oculto ? 'apagado' : ''} ${marca?.c.join('.') === c.join('.') ? 'solta-' + marca.onde : ''}`}
              onClick={() => escolher(c)} draggable
              onDragStart={e => { arrastado = c; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.nome); }}
              onDragEnd={() => { arrastado = null; setMarca(null); }}
              onDragOver={e => { if (!arrastado || prefixo(arrastado, c)) return; e.preventDefault(); e.stopPropagation(); setMarca({ c, onde: onde(e, it) }); }}
              onDragLeave={() => setMarca(null)}
              onDrop={e => { e.preventDefault(); e.stopPropagation(); if (arrastado) soltar(arrastado, { c, onde: onde(e, it) }); arrastado = null; setMarca(null); }}>
              <span className="pega" title="arraste">⠿</span>
              <span className="num">{num}</span>
              <span className={`tag t-${it.tipo}`}>{ROTULO[it.tipo]}</span>
              <span className="nome">{it.nome}</span>
              {extra && <span className="mudo">{extra}</span>}
              {it.oculto && <span className="mudo">oculto</span>}
              <span className="setas" onClick={e => e.stopPropagation()}>
                <button disabled={i === 0} onClick={() => mover(c, -1)} title="subir">▲</button>
                <button disabled={i === itens.length - 1} onClick={() => mover(c, 1)} title="descer">▼</button>
              </span>
            </div>
            {it.tipo === 'submenu' && !!it.itens?.length && <Ramo itens={it.itens} base={c} sel={sel} escolher={escolher} mover={mover} soltar={soltar} />}
          </li>
        );
      })}
    </ul>
  );
}

function PreVisualizacao({ itens, titulo, raiz }: { itens: ItemMenu[]; titulo: string; raiz: boolean }) {
  const vis = itens.filter(i => !i.oculto);
  const barra = '='.repeat(12);
  return (
    <pre className="previa-kit">
      <span className="ciano">{`${barra} ${titulo} ${barra}`}</span>{'\n'}
      {raiz && ' PC: CLIENTE-PC\n\n'}
      {vis.map((it, i) => `${String(i + 1).padStart(3)}  ${it.nome}${it.tipo === 'submenu' ? ' >' : ''}\n${it.desc ? `      ${it.desc}\n` : ''}`).join('')}
      {`  0  ${raiz ? 'Sair' : 'Voltar'}\n`}
      <span className="ciano">{'='.repeat(titulo.length + 26)}</span>{'\n'}
      Opcao: _
    </pre>
  );
}

// ------------------------------------------------------------ editor do item
function Editor({ it, scripts, mudar, tirar }: { it: ItemMenu; scripts: ScriptProprio[]; mudar: (c: Partial<ItemMenu>) => void; tirar: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const [chat, setChat] = useState(false);
  const { log } = useConsole();
  // salvar o que veio do chat: script proprio grava por cima; link vira uma copia sua em scripts/
  const usarChat = async (codigo: string, confirmado: boolean) => {
    const nome = it.script ?? `${(it.nome || 'script').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'script'}.ps1`;
    const r = await enviar<{ msg: string }>('/api/scripts/salvar', { nome, codigo, confirmado });
    if (!it.script) mudar({ script: nome, url: undefined });
    log(`${nome}: ${r.msg}${it.script ? '' : ' O item agora roda a sua cópia (falta publicar o menu).'}`);
  };
  return (
    <aside className="ficha">
      <header className="ficha-cab">
        <div><span className={`tag t-${it.tipo}`}>{ROTULO[it.tipo]}</span>{it.tipo === 'interno' && <span className="mudo"> · {INTERNO_TXT[it.id!]}</span>}</div>
      </header>
      <Campo rotulo="nome no menu" value={it.nome} onChange={e => mudar({ nome: e.target.value })} />
      {it.tipo !== 'interno' && <Campo rotulo="descrição (aparece embaixo do nome)" value={it.desc ?? ''} onChange={e => mudar({ desc: e.target.value })} />}
      <label className="marca"><input type="checkbox" checked={!!it.oculto} onChange={e => mudar({ oculto: e.target.checked || undefined })} /> esconder do menu</label>

      {it.tipo === 'interno' && (
        <>
          <h3>rodar antes</h3>
          <ListaPassos passos={it.antes ?? []} scripts={scripts} mudar={p => mudar({ antes: p })} />
          <h3>rodar depois</h3>
          <ListaPassos passos={it.depois ?? []} scripts={scripts} mudar={p => mudar({ depois: p })} />
        </>
      )}

      {it.tipo === 'script' && (
        <>
          <h3>o que roda</h3>
          <p className="ajuda">Cole o link do repositório no GitHub: o painel acha sozinho o comando irm no README dele. Também vale o link direto do script ou o irm inteiro.</p>
          <Fonte passo={{ nome: it.nome, url: it.url, script: it.script }} scripts={scripts}
            mudar={p => mudar({ url: p.url || undefined, script: p.script || undefined, ...(it.nome === 'novo script' && p.nome ? { nome: p.nome } : {}) })} />
          <label className="marca"><input type="checkbox" checked={!!it.janela} onChange={e => mudar({ janela: e.target.checked || undefined })} /> abrir em outra janela (para programas com tela própria, como o WinUtil)</label>
          {!(it.url || it.script) && <>
            <div className="acoes"><Botao tipo="pri" onClick={() => setChat(true)}>criar script com ia</Botao></div>
            <ChatIA aberto={chat} fechar={() => setChat(false)} titulo={it.nome} botaoUsar="salvar como script meu"
              carregar={async () => ''} usar={usarChat} />
          </>}
          {(it.url || it.script) && <>
            <h3>teste</h3>
            <TesteWindows key={'teste:' + (it.url || it.script)} alvo={it.script ? { script: it.script } : { url: it.url }} />
            <h3>ia</h3>
            <div className="acoes"><Botao tipo="pri" onClick={() => setChat(true)}>abrir chat com ia</Botao></div>
            <PainelIA key={'ia:' + (it.url || it.script)} fonte={it.script ? { script: it.script } : { url: it.url }} />
            <ChatIA aberto={chat} fechar={() => setChat(false)} titulo={it.nome}
              botaoUsar={it.script ? 'salvar o script' : 'salvar como script meu'}
              carregar={async () => (await enviar<{ codigo: string }>('/api/ia/conteudo', it.script ? { script: it.script } : { url: it.url })).codigo}
              usar={usarChat} />
          </>}
        </>
      )}

      {it.tipo === 'sequencia' && (
        <>
          <h3>passos, na ordem</h3>
          <ListaPassos passos={it.passos ?? []} scripts={scripts} mudar={p => mudar({ passos: p })} />
        </>
      )}

      {it.tipo === 'submenu' && <p className="ajuda">Com o submenu selecionado, + link ou script / + submenu / + sequência entram dentro dele.</p>}

      {it.tipo !== 'interno' && (
        <div className="acoes"><Botao tipo="perigo" onClick={() => setConfirmar(true)}>tirar do menu</Botao></div>
      )}
      <Confirmar aberto={confirmar} titulo="tirar do menu" botao="tirar"
        texto={<>Tirar <b>{it.nome}</b>{it.tipo === 'submenu' ? ' e tudo que está dentro dele' : ''} do menu? Só vale depois de publicar.</>}
        nao={() => setConfirmar(false)} sim={() => { setConfirmar(false); tirar(); }} />
    </aside>
  );
}

// Lista de passos (antes/depois de um interno, ou de uma sequencia)
function ListaPassos({ passos, scripts, mudar }: { passos: Passo[]; scripts: ScriptProprio[]; mudar: (p: Passo[]) => void }) {
  const [novo, setNovo] = useState<Passo | null>(null);
  const [ver, setVer] = useState<Passo | null>(null);
  const troca = (i: number, d: number) => { const p = [...passos]; p.splice(i + d, 0, p.splice(i, 1)[0]); mudar(p); };
  const [arr, setArr] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const largar = (para: number) => {
    if (arr === null || arr === para) return;
    const p = [...passos]; const [x] = p.splice(arr, 1); p.splice(para, 0, x); mudar(p);
  };
  return (
    <div className="passos">
      {!passos.length && <p className="mudo">nenhum</p>}
      {passos.map((p, i) => (
        <div key={i} className={`passo ${sobre === i && arr !== i ? (arr! < i ? 'solta-depois' : 'solta-antes') : ''}`} draggable
          onDragStart={e => { setArr(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.nome); e.stopPropagation(); }}
          onDragEnd={() => { setArr(null); setSobre(null); }}
          onDragOver={e => { if (arr === null) return; e.preventDefault(); e.stopPropagation(); setSobre(i); }}
          onDrop={e => { e.preventDefault(); e.stopPropagation(); largar(i); setArr(null); setSobre(null); }}>
          <span className="pega" title="arraste">⠿</span>
          <span className="num">{i + 1}</span>
          <div className="passo-txt"><b>{p.nome}</b><span className="mudo">{p.script ? `scripts/${p.script}` : p.url}</span></div>
          <Botao mini onClick={() => setVer(p)}>ia</Botao>
          <Botao mini disabled={!i} onClick={() => troca(i, -1)}>▲</Botao>
          <Botao mini disabled={i === passos.length - 1} onClick={() => troca(i, 1)}>▼</Botao>
          <Botao mini tipo="perigo" onClick={() => mudar(passos.filter((_, j) => j !== i))}>tirar</Botao>
        </div>
      ))}
      {novo ? (
        <div className="novo-passo">
          <Fonte passo={novo} scripts={scripts} mudar={setNovo} comNome />
          <div className="acoes">
            <Botao onClick={() => setNovo(null)}>cancelar</Botao>
            <Botao tipo="pri" disabled={!novo.nome.trim() || !(novo.url || novo.script)} onClick={() => { mudar([...passos, novo]); setNovo(null); }}>adicionar passo</Botao>
          </div>
        </div>
      ) : <Botao onClick={() => setNovo({ nome: '' })}>+ passo</Botao>}
      <Modal titulo={`ia · ${ver?.nome ?? ''}`} aberto={ver !== null} fechar={() => setVer(null)}>
        {ver && <PainelIA fonte={ver.script ? { script: ver.script } : { url: ver.url }} />}
      </Modal>
    </div>
  );
}

// De onde vem o script: um link (github, irm, url) ou um script seu (scripts/)
function Fonte({ passo, scripts, mudar, comNome }: { passo: Passo; scripts: ScriptProprio[]; mudar: (p: Passo) => void; comNome?: boolean }) {
  const [modo, setModo] = useState<'link' | 'meu'>(passo.script ? 'meu' : 'link');
  const [texto, setTexto] = useState(passo.url ?? '');
  const [achado, setAchado] = useState<Resolvido | null>(null);
  const [erro, setErro] = useState('');
  const [procurando, setProcurando] = useState(false);
  const opcoes = useMemo(() => scripts.map(s => s.nome), [scripts]);

  const resolver = async (v: string) => {
    v = v.trim();
    if (!v) return;
    setProcurando(true); setErro(''); setAchado(null);
    try {
      const r = await enviar<Resolvido>('/api/link/resolver', { url: v });
      setAchado(r);
      mudar({ ...passo, url: r.url, script: undefined, nome: passo.nome || r.nome });
    } catch (e) { setErro((e as Error).message); }
    setProcurando(false);
  };

  return (
    <div className="fonte">
      <div className="abas">
        <button className={modo === 'link' ? 'ativa' : ''} onClick={() => setModo('link')}>link</button>
        <button className={modo === 'meu' ? 'ativa' : ''} onClick={() => setModo('meu')}>script meu</button>
      </div>
      {modo === 'link' ? (
        <>
          <Campo rotulo="link do github, link do script ou o comando irm inteiro" placeholder="github.com/dono/projeto" value={texto}
            onChange={e => setTexto(e.target.value)} onPaste={e => resolver(e.clipboardData.getData('text'))} onBlur={() => texto !== passo.url && resolver(texto)} />
          {procurando && <p className="resolvido mudo">procurando o script...</p>}
          {erro && <p className="resolvido txt-erro">{erro}</p>}
          {(achado || passo.url) && <p className="resolvido">script: <code>{passo.url ?? achado?.url}</code>{achado?.origem && !(achado.opcoes && achado.opcoes.length > 1) && <span className="mudo"> ({achado.origem})</span>}</p>}
          {achado?.opcoes && achado.opcoes.length > 1 && (
            <div className="opcoes-readme">
              <p className="txt-alerta">O README tem {achado.opcoes.length} comandos diferentes. Escolha qual o kit vai rodar:</p>
              {achado.opcoes.map(o => (
                <label key={o.url} className={`opcao ${passo.url === o.url ? 'sel' : ''}`}>
                  <input type="radio" name={`readme-${achado.url}`} checked={passo.url === o.url} onChange={() => mudar({ ...passo, url: o.url, script: undefined })} />
                  <span><code>{o.url}</code><span className="mudo">{o.linha}</span></span>
                </label>
              ))}
            </div>
          )}
        </>
      ) : (
        <label className="campo">
          <span>script de scripts/ (crie na tela scripts)</span>
          <select className="seletor largo" value={passo.script ?? ''} onChange={e => mudar({ ...passo, script: e.target.value || undefined, url: undefined, nome: passo.nome || e.target.value.replace(/\.\w+$/, '') })}>
            <option value="">escolha...</option>
            {opcoes.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      )}
      {comNome && <Campo rotulo="nome do passo" value={passo.nome} onChange={e => mudar({ ...passo, nome: e.target.value })} />}
    </div>
  );
}

