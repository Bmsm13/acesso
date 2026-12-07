import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enviar, pegar, quando } from '../api';
import { useAcao, useConsole } from '../console';
import type { Cliente } from '../tipos';
import { Area, Botao, Cabecalho, Campo, Estado, Modal } from '../ui';

type Pedido = { pc: string; usuario: string; link: string; quando: string; minutos: number; expirado: boolean };

export default function Clientes({ aoContar }: { aoContar: (online: number, total: number) => void }) {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState('');
  const [ocultos, setOcultos] = useState(false);
  const [sel, setSel] = useState<string | null>(() => location.hash.split('/')[1] || null);
  const busca = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    try {
      pegar<Pedido[]>('/api/pedidos').then(setPedidos, () => {});
      const l = await pegar<Cliente[]>('/api/clientes');
      setLista(l);
      setErro('');
      const vis = l.filter(c => !c.oculto);
      aoContar(vis.filter(c => c.online).length, vis.length);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [aoContar]);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 10000);
    return () => clearInterval(t);
  }, [carregar]);

  // "/" foca a busca
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea')) {
        e.preventDefault();
        busca.current?.focus();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const escolher = (id: string) => {
    setSel(id);
    history.replaceState(null, '', `#clientes/${id}`);
  };

  const visiveis = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return (lista ?? [])
      .filter(c => ocultos || !c.oculto)
      .filter(c => !f || [c.apelido, c.host, c.usuario, c.ip, c.notas, c.telefone].join(' ').toLowerCase().includes(f));
  }, [lista, filtro, ocultos]);

  const atual = lista?.find(c => c.id === sel) ?? null;
  const nOcultos = lista?.filter(c => c.oculto).length ?? 0;

  return (
    <>
      <Cabecalho comando="clientes" descricao="PCs que rodaram o acesso, vistos pelo Tailscale deste computador">
        <Botao onClick={carregar}>atualizar</Botao>
      </Cabecalho>

      {pedidos.length > 0 && (
        <div className="pedidos">
          {pedidos.map(p => (
            <div key={p.pc + p.quando} className={`pedido ${p.expirado ? 'velho' : ''}`}>
              <div>
                <b>{p.pc}</b> <span className="mudo">({p.usuario})</span> pediu acesso há {p.minutos} min
                <div className="mudo">{p.expirado
                  ? 'passou de 15 min: o acesso.ps1 desistiu. Peça para rodar de novo.'
                  : 'o acesso.ps1 está esperando: aprove e depois clique em Connect. O PC aparece na lista em seguida.'}</div>
              </div>
              {!p.expirado && <a className="btn pri" href={p.link} target="_blank" rel="noreferrer">aprovar</a>}
            </div>
          ))}
        </div>
      )}

      <div className="dividido">
        <div>
          <div className="barra-filtro">
            <input ref={busca} className="busca" placeholder="/ buscar nome, usuário, ip, nota" value={filtro} onChange={e => setFiltro(e.target.value)} spellCheck={false} />
            {nOcultos > 0 && (
              <label className="marca">
                <input type="checkbox" checked={ocultos} onChange={e => setOcultos(e.target.checked)} /> ocultos ({nOcultos})
              </label>
            )}
          </div>
          <table className="tabela clicavel">
            <thead>
              <tr><th>estado</th><th>nome</th><th>usuário</th><th>ip</th><th>visto</th></tr>
            </thead>
            <tbody>
              {erro && <tr><td colSpan={5} className="txt-erro">{erro}</td></tr>}
              {!erro && lista === null && <tr><td colSpan={5} className="mudo">carregando...</td></tr>}
              {!erro && lista && !visiveis.length && <tr><td colSpan={5} className="mudo">nenhum cliente{filtro && ' com esse filtro'}</td></tr>}
              {visiveis.map(c => (
                <tr key={c.id} className={`${c.id === sel ? 'sel' : ''} ${c.oculto ? 'apagado' : ''}`} onClick={() => escolher(c.id)}>
                  <td>
                    <Estado on={c.online} />
                    {c.remocao && c.remocao.estado !== 'feito' && <span className={`selo ${c.remocao.estado}`}>{c.remocao.estado}</span>}
                  </td>
                  <td>{c.apelido || c.host}{c.apelido && <div className="mudo">{c.host}</div>}</td>
                  <td>{c.usuario || <span className="mudo">-</span>}</td>
                  <td className="ip">{c.ip}</td>
                  <td className="mudo">{c.online ? 'agora' : quando(c.visto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {atual ? <Ficha key={atual.id} c={atual} recarregar={carregar} /> : <div className="ficha vazia">selecione um cliente</div>}
      </div>
    </>
  );
}

function Ficha({ c, recarregar }: { c: Cliente; recarregar: () => Promise<void> }) {
  const acao = useAcao();
  const { copiar } = useConsole();
  const [f, setF] = useState({ apelido: c.apelido, usuario: c.usuario, telefone: c.telefone, notas: c.notas });
  const [nota, setNota] = useState('');
  const [remover, setRemover] = useState(false);
  const mudou = f.apelido !== c.apelido || f.usuario !== c.usuario || f.telefone !== c.telefone || f.notas !== c.notas;
  const ssh = f.usuario ? `ssh ${f.usuario}@${c.ip}` : '';
  const nome = c.apelido || c.host;

  const salvar = async () => {
    await acao(() => enviar('/api/clientes/ficha', { id: c.id, ...f }), () => `ficha de ${nome} salva`);
    recarregar();
  };
  const anotar = async () => {
    if (!nota.trim()) return;
    const r = await acao(() => enviar('/api/clientes/historico', { id: c.id, texto: nota }), () => `anotado em ${nome}`);
    if (r) { setNota(''); recarregar(); }
  };
  const fechar = useCallback(() => setRemover(false), []);

  return (
    <aside className="ficha">
      <header className="ficha-cab">
        <div>
          <h2>{nome}</h2>
          <Estado on={c.online} texto={c.online ? 'online' : `offline há ${quando(c.visto)}`} />
        </div>
      </header>

      <div className="acoes">
        <Botao tipo="pri" disabled={!c.online || !c.usuario || mudou}
          title={!c.usuario ? 'preencha o usuário do Windows' : !c.online ? 'PC offline' : mudou ? 'salve a ficha antes' : ''}
          onClick={() => acao(() => enviar('/api/clientes/ssh', { id: c.id }))}>abrir ssh</Botao>
        <Botao disabled={!ssh} onClick={() => copiar(ssh)}>copiar ssh</Botao>
        <Botao tipo="perigo" onClick={() => setRemover(true)}>remover</Botao>
      </div>

      {c.remocao && <AvisoRemocao c={c} recarregar={recarregar} />}

      <dl className="dados">
        <dt>host</dt><dd>{c.host}</dd>
        <dt>ip</dt><dd className="ip">{c.ip}</dd>
        <dt>dns</dt><dd>{c.dns}</dd>
        <dt>sistema</dt><dd>{c.os}</dd>
        <dt>id</dt><dd className="mudo">{c.id}</dd>
      </dl>

      {Object.keys(c.info).length > 0 && (
        <>
          <h3>o que o acesso.ps1 mandou <span className="mudo">· há {quando(c.info_quando)}</span></h3>
          <dl className="dados info">
            {Object.entries(c.info).map(([k, v]) => [<dt key={k + 't'}>{k.toLowerCase()}</dt>, <dd key={k + 'd'}>{v}</dd>])}
          </dl>
        </>
      )}

      <div className="grade-2">
        <Campo rotulo="apelido" placeholder={c.host} value={f.apelido} onChange={e => setF({ ...f, apelido: e.target.value })} />
        <Campo rotulo={`usuário do windows${c.usuario_origem && f.usuario === c.usuario ? ' · ' + c.usuario_origem : ''}`} placeholder="vem sozinho do acesso.ps1" value={f.usuario} onChange={e => setF({ ...f, usuario: e.target.value })} />
      </div>
      <Campo rotulo="telefone" value={f.telefone} onChange={e => setF({ ...f, telefone: e.target.value })} />
      <Area rotulo="notas" value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} />
      <div className="acoes"><Botao tipo={mudou ? 'pri' : 'normal'} disabled={!mudou} onClick={salvar}>salvar ficha</Botao></div>

      <h3>histórico</h3>
      <div className="linha-nota">
        <input placeholder="o que foi feito: limpeza, troca de ssd..." value={nota} onChange={e => setNota(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && anotar()} spellCheck={false} />
        <Botao onClick={anotar}>anotar</Botao>
      </div>
      <ul className="historico">
        {c.historico.length ? c.historico.map((h, i) => (
          <li key={i}><span>{h.quando}</span>{h.texto}</li>
        )) : <li className="mudo">nada anotado ainda</li>}
      </ul>

      <Modal titulo={`remover ${nome}`} aberto={remover} fechar={fechar}>
        <Remover c={c} fechar={fechar} recarregar={recarregar} />
      </Modal>
    </aside>
  );
}

function AvisoRemocao({ c, recarregar }: { c: Cliente; recarregar: () => Promise<void> }) {
  const acao = useAcao();
  const r = c.remocao!;
  const texto = { pendente: 'remoção pendente', executando: 'removendo', feito: 'removido', erro: 'remoção falhou' }[r.estado];
  return (
    <div className={`aviso-remocao ${r.estado}`}>
      <div><b>{texto}</b> <span className="mudo">{r.quando}</span><div>{r.msg}</div></div>
      {(r.estado === 'pendente' || r.estado === 'erro' || r.estado === 'feito') && (
        <Botao mini onClick={async () => { await acao(() => enviar('/api/clientes/cancelar-remocao', { id: c.id })); recarregar(); }}>
          {r.estado === 'pendente' ? 'cancelar' : 'limpar'}
        </Botao>
      )}
    </div>
  );
}

function Remover({ c, fechar, recarregar }: { c: Cliente; fechar: () => void; recarregar: () => Promise<void> }) {
  const acao = useAcao();
  const [rodando, setRodando] = useState(false);
  const ir = async (nivel: string) => {
    setRodando(true);
    const r = await acao(() => enviar('/api/clientes/remover', { id: c.id, nivel }));
    setRodando(false);
    if (r) { fechar(); recarregar(); }
  };
  const mostrar = async () => {
    await acao(() => enviar('/api/clientes/mostrar', { id: c.id }));
    fechar(); recarregar();
  };
  return (
    <div className="niveis">
      <p className="mudo">Nada disso apaga arquivo, programa ou dado da pessoa. Só tira o seu acesso.</p>
      {c.oculto ? (
        <div className="nivel">
          <div><b>voltar para a lista</b><p>Está escondido. Volta a aparecer normalmente.</p></div>
          <Botao disabled={rodando} onClick={mostrar}>mostrar</Botao>
        </div>
      ) : (
        <div className="nivel">
          <div><b>1. esconder do painel</b><p>Some da lista. O acesso continua funcionando.</p></div>
          <Botao disabled={rodando} onClick={() => ir('ocultar')}>esconder</Botao>
        </div>
      )}
      <div className="nivel">
        <div><b>2. tirar do tailscale</b><p>O PC sai da sua rede na hora, online ou offline. A chave e o SSH ficam no PC, mas ninguém de fora alcança.</p></div>
        <Botao tipo="perigo" disabled={rodando} onClick={() => ir('tailscale')}>tirar da rede</Botao>
      </div>
      <div className="nivel">
        <div>
          <b>3. encerrar acesso completo</b>
          <p>Pelo SSH: apaga a sua chave, desliga e desinstala o SSH, fecha a porta 22 e desinstala o Tailscale. Depois tira da rede.
            {!c.online && <> <span className="txt-alerta">PC offline: fica pendente e roda sozinho quando ele voltar.</span></>}</p>
        </div>
        <Botao tipo="perigo" disabled={rodando || !c.usuario} title={c.usuario ? '' : 'preencha o usuário do Windows'} onClick={() => ir('completo')}>
          {c.online ? 'encerrar' : 'agendar'}
        </Botao>
      </div>
    </div>
  );
}
