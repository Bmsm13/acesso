import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enviar, pegar, quando } from '../api';
import { useAcao, useConsole } from '../console';
import type { Cliente } from '../tipos';
import { Area, Botao, Cabecalho, Campo, Confirmar, Estado, Interruptor, Modal } from '../ui';

type Relatorio = { chave: string; pc: string; usuario: string; quando: string; tamanho: number };

type Pedido = { pc: string; usuario: string; link?: string; modo?: 'chave'; estado?: string; quando: string; minutos: number; expirado: boolean };

export default function Clientes({ aoContar }: { aoContar: (online: number, total: number) => void }) {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [rels, setRels] = useState<Relatorio[]>([]);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState('');
  const [ocultos, setOcultos] = useState(false);
  const [sel, setSel] = useState<string | null>(() => location.hash.split('/')[1] || null);
  const busca = useRef<HTMLInputElement>(null);
  const acaoTopo = useAcao();

  const carregar = useCallback(async () => {
    try {
      pegar<Pedido[]>('/api/pedidos').then(setPedidos, () => {});
      pegar<Relatorio[]>('/api/relatorios').then(setRels, () => {});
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
                  : p.modo === 'chave' ? 'o acesso.ps1 está esperando. Aprovou, o PC entra na rede sozinho (uma vez só: depois fica até você remover).'
                  : 'o acesso.ps1 está esperando: aprove no site e clique em Connect. O PC aparece na lista em seguida.'}</div>
              </div>
              {!p.expirado && p.modo === 'chave' && p.estado === 'esperando' && (
                <span className="acoes-linha">
                  <Botao mini tipo="perigo" onClick={async () => { await acaoTopo(() => enviar('/api/pedidos/aprovar', { pc: p.pc, recusar: true })); carregar(); }}>recusar</Botao>
                  <Botao tipo="pri" onClick={async () => { await acaoTopo(() => enviar('/api/pedidos/aprovar', { pc: p.pc })); carregar(); }}>aprovar</Botao>
                </span>
              )}
              {!p.expirado && p.modo === 'chave' && p.estado !== 'esperando' && <span className="mudo">{p.estado === 'aprovado' || p.estado === 'entregue' ? 'aprovado: entrando na rede...' : p.estado}</span>}
              {!p.expirado && p.modo !== 'chave' && <a className="btn pri" href={p.link} target="_blank" rel="noreferrer">aprovar no site</a>}
              {p.expirado && <Botao mini onClick={async () => { await acaoTopo(() => enviar('/api/relatorios/apagar', { chave: `login:${p.pc}` }), () => `pedido de ${p.pc} dispensado`); carregar(); }}>dispensar</Botao>}
            </div>
          ))}
        </div>
      )}

      {(() => {
        const hosts = new Set((lista ?? []).map(c => c.host.toLowerCase()));
        const soltos = rels.filter(r => !hosts.has(r.pc.toLowerCase()));
        return soltos.length > 0 && (
          <details className="soltos">
            <summary>{soltos.length} relatório(s) de PCs que não estão na lista (rodaram o kit sem o acesso remoto)</summary>
            <ListaRelatorios rels={soltos} recarregar={carregar} />
          </details>
        );
      })()}

      <div className="dividido">
        <div>
          <div className="barra-filtro">
            <input ref={busca} className="busca" placeholder="/ buscar nome, usuário, ip, nota" value={filtro} onChange={e => setFiltro(e.target.value)} spellCheck={false} />
            {nOcultos > 0 && (
              <Interruptor ligado={ocultos} mudar={setOcultos}>mostrar ocultos ({nOcultos})</Interruptor>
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

        {atual ? <Ficha key={atual.id} c={atual} recarregar={carregar} rels={rels.filter(r => r.pc.toLowerCase() === atual.host.toLowerCase())} />
          : <div className="ficha vazia">selecione um cliente</div>}
      </div>
    </>
  );
}

function Ficha({ c, recarregar, rels }: { c: Cliente; recarregar: () => Promise<void>; rels: Relatorio[] }) {
  const acao = useAcao();
  const { copiar, log } = useConsole();
  const [f, setF] = useState({ apelido: c.apelido, usuario: c.usuario, telefone: c.telefone, senha: c.senha ?? '', notas: c.notas });
  const [verSenha, setVerSenha] = useState(false);
  const [nota, setNota] = useState('');
  const [remover, setRemover] = useState(false);
  const [tela, setTela] = useState('');   // fase da tela remota em andamento ('' = parada)
  type EstadoTela = { fase: string; fim: boolean; erro: string; msg: string };
  const abrirTela = async () => {
    if (tela) return;
    const r = await acao(() => enviar<EstadoTela>('/api/clientes/tela', { id: c.id }), () => '');
    if (!r) return;
    let fase = '';
    setTela('conectando');
    log(`tela ${c.apelido || c.host}: conectando pelo SSH`, 'info');
    for (;;) {
      await new Promise(ok => setTimeout(ok, 1200));
      let e: EstadoTela;
      try { e = await enviar<EstadoTela>('/api/clientes/tela/estado', { id: c.id }); } catch { continue; }
      if (e.fase && e.fase !== fase) { fase = e.fase; setTela(fase.split(':')[0]); log(`tela ${c.apelido || c.host}: ${fase}`, 'info'); }
      if (e.fim) { setTela(''); if (e.erro) log(e.erro, 'erro'); else if (e.msg) log(e.msg); return; }
    }
  };
  const mudou = f.apelido !== c.apelido || f.usuario !== c.usuario || f.telefone !== c.telefone || f.senha !== (c.senha ?? '') || f.notas !== c.notas;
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
        <Botao disabled={!c.online || !c.usuario || mudou}
          title="vê e mexe na mesma tela do cliente (RustDesk pelo Tailscale). Se faltar, instala pelo SSH sem aparecer nada; senha nova a cada conexão, sem precisar aceitar"
          onClick={abrirTela}>{tela ? `tela… ${tela}` : 'tela'}</Botao>
        <Botao disabled={!c.online || !c.usuario || mudou} title="abre os arquivos do PC pelo SSH (SFTP)"
          onClick={() => acao(() => enviar('/api/clientes/arquivos', { id: c.id }))}>arquivos</Botao>
        <Botao disabled={!c.online || !c.usuario || mudou} title="Pi no PC do cliente pelo SSH: não aparece na tela dele; instala se faltar"
          onClick={() => acao(() => enviar('/api/clientes/pi', { id: c.id }))}>pi</Botao>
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
      <div className="grade-2">
        <Campo rotulo="telefone" value={f.telefone} onChange={e => setF({ ...f, telefone: e.target.value })} />
        <div className="campo-senha">
          <Campo rotulo="senha do windows (tela bloqueada)" type={verSenha ? 'text' : 'password'} autoComplete="off"
            placeholder="só neste PC" value={f.senha} onChange={e => setF({ ...f, senha: e.target.value })} />
          <Botao mini onClick={() => setVerSenha(v => !v)}>{verSenha ? 'esconder' : 'ver'}</Botao>
          <Botao mini disabled={!f.senha} onClick={() => navigator.clipboard.writeText(f.senha).then(() => log('senha copiada', 'info'))}>copiar</Botao>
        </div>
      </div>
      <Area rotulo="notas" value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} />
      <div className="acoes"><Botao tipo={mudou ? 'pri' : 'normal'} disabled={!mudou} onClick={salvar}>salvar ficha</Botao></div>

      <h3>relatórios do diagnóstico</h3>
      <ListaRelatorios rels={rels} recarregar={recarregar} />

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

function ListaRelatorios({ rels, recarregar }: { rels: Relatorio[]; recarregar: () => Promise<void> }) {
  const acao = useAcao();
  const { copiar } = useConsole();
  const [ver, setVer] = useState<(Relatorio & { texto: string }) | null>(null);
  const [apagar, setApagar] = useState<Relatorio | null>(null);
  if (!rels.length) return <p className="mudo">nenhum: aparece aqui quando rodarem o diagnóstico do kit neste PC</p>;
  return (
    <>
      <ul className="historico">
        {rels.map(r => (
          <li key={r.chave} className="rel">
            <span>{new Date(r.quando).toLocaleString('pt-BR')}</span>
            <span className="rel-linha">
              {r.pc} <span className="mudo">· {r.usuario} · {(r.tamanho / 1024).toFixed(1)} KB</span>
              <span className="rel-acoes">
                <Botao mini onClick={async () => { const t = await acao(() => pegar<Relatorio & { texto: string }>(`/api/relatorios/ver?chave=${encodeURIComponent(r.chave)}`), () => ''); if (t) setVer(t); }}>ver</Botao>
                <Botao mini tipo="perigo" onClick={() => setApagar(r)}>apagar</Botao>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <Modal titulo={`diagnóstico · ${ver?.pc ?? ''} · ${ver ? new Date(ver.quando).toLocaleString('pt-BR') : ''}`} aberto={ver !== null} fechar={() => setVer(null)}>
        <div className="acoes"><Botao onClick={() => ver && copiar(ver.texto)}>copiar texto</Botao></div>
        <pre className="previa">{ver?.texto}</pre>
      </Modal>
      <Confirmar aberto={apagar !== null} titulo="apagar relatório" botao="apagar" texto={<>Apagar o relatório de <b>{apagar?.pc}</b>?</>}
        nao={() => setApagar(null)}
        sim={async () => { const r = apagar!; setApagar(null); await acao(() => enviar('/api/relatorios/apagar', { chave: r.chave })); recarregar(); }} />
    </>
  );
}
