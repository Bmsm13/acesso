import { useEffect, useRef, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao, useConsole } from '../console';
import type { Resolvido, Terceiro } from '../tipos';
import { Botao, Cabecalho, Campo, Confirmar, Modal, Secao } from '../ui';

const COMANDOS: [string, string][] = [
  ['kit de manutenção', 'irm bmsm.uk/s/kit.ps1 | iex'],
  ['só o acesso remoto', 'irm bmsm.uk/s/acesso.ps1 | iex'],
  ['acesso com dois cliques', 'https://bmsm.uk/s/acesso.exe'],
  ['remover o acesso', 'irm bmsm.uk/s/remover.ps1 | iex'],
];

export default function Ferramentas() {
  const { copiar } = useConsole();
  return (
    <>
      <Cabecalho comando="ferramentas" descricao="o que vai para o PC do cliente" />
      <Secao titulo="comandos para o cliente">
        <p className="ajuda">O cliente abre o PowerShell e cola. Clique na linha para copiar.</p>
        <div className="comandos">
          {COMANDOS.map(([nome, cmd]) => (
            <button key={cmd} className="cmd" onClick={() => copiar(cmd)}>
              <span className="mudo">{nome}</span>
              <code><span className="prompt">PS&gt;</span> {cmd}</code>
              <span className="copiar">copiar</span>
            </button>
          ))}
        </div>
      </Secao>
      <Terceiros />
    </>
  );
}

function Terceiros() {
  const acao = useAcao();
  const { log } = useConsole();
  const [lista, setLista] = useState<Terceiro[]>([]);
  const [url, setUrl] = useState('');
  const [nome, setNome] = useState('');
  const [desc, setDesc] = useState('');
  const [achado, setAchado] = useState<Resolvido | null>(null);
  const [procurando, setProcurando] = useState(false);
  const [erroLink, setErroLink] = useState('');
  const [previa, setPrevia] = useState<{ texto: string; alertas: string[] } | null>(null);
  const [confirmar, setConfirmar] = useState<string[] | null>(null);
  const [tirar, setTirar] = useState<{ i: number; nome: string } | null>(null);
  const [publicando, setPublicando] = useState(false);
  const ultimo = useRef('');

  useEffect(() => {
    pegar<Terceiro[]>('/api/terceiros').then(setLista, e => log(e.message, 'erro'));
  }, [log]);

  // colou o link: descobre o script e preenche nome e descricao vazios
  const resolver = async (v = url) => {
    v = v.trim();
    if (!v || v === ultimo.current) return;
    ultimo.current = v;
    setProcurando(true); setErroLink(''); setAchado(null);
    try {
      const r = await enviar<Resolvido>('/api/terceiros/resolver', { url: v });
      setAchado(r);
      setNome(n => n || r.nome);
      setDesc(d => d || r.desc);
    } catch (e) {
      setErroLink((e as Error).message);
    } finally {
      setProcurando(false);
    }
  };

  const ver = async () => {
    const r = await acao(() => enviar<{ ok: boolean; aviso: string; texto: string; url: string; alertas: string[] }>('/api/terceiros/ver', { url }),
      r => (r.ok ? `script de ${r.url} baixado: leia antes, roda como administrador` : ''));
    if (r) {
      setPrevia({ texto: r.texto || '(vazio)', alertas: r.alertas || [] });
      if (!r.ok) log(r.aviso, 'erro');
      (r.alertas || []).forEach(a => log(`atenção: ${a}`, 'erro'));
    }
  };

  const publicar = async (confirmado = false) => {
    setPublicando(true); setConfirmar(null);
    let r: { msg: string; lista: Terceiro[] } | undefined;
    try {
      r = await enviar<{ msg: string; lista: Terceiro[] }>('/api/terceiros/adicionar', { url, nome, desc, confirmado });
      log(r.msg);
    } catch (e) {
      const err = e as Error & { status?: number; dados?: { alertas?: string[] } };
      if (err.status === 409 && err.dados?.alertas) setConfirmar(err.dados.alertas);   // so avisa: voce decide
      else log(err.message, 'erro');
    }
    setPublicando(false);
    if (r) {
      setLista(r.lista);
      setUrl(''); setNome(''); setDesc(''); setAchado(null); ultimo.current = '';
    }
  };

  const mexer = async (rota: string, dados: object) => {
    log('publicando...', 'info');
    const r = await acao(() => enviar<{ msg: string; lista: Terceiro[] }>(rota, dados));
    if (r) setLista(r.lista);
  };

  return (
    <Secao titulo="scripts de terceiros" extra={<span className="mudo">opção 6 do kit · {lista.length} itens</span>}>
      <p className="ajuda">Aparecem numerados no kit nesta ordem. Toda mudança é publicada na hora e chega ao kit em até 5 minutos.</p>
      <table className="tabela">
        <thead><tr><th className="n">nº</th><th>nome</th><th>script</th><th /></tr></thead>
        <tbody>
          {!lista.length && <tr><td colSpan={4} className="mudo">lista vazia</td></tr>}
          {lista.map((t, i) => (
            <tr key={t.url}>
              <td className="n">{i + 1}</td>
              <td>{t.nome}<div className="mudo">{t.desc}</div></td>
              <td className="url" title={t.url}>{t.url}</td>
              <td className="acoes-linha">
                <Botao mini disabled={!i} onClick={() => mexer('/api/terceiros/mover', { i, para: i - 1 })}>subir</Botao>
                <Botao mini disabled={i === lista.length - 1} onClick={() => mexer('/api/terceiros/mover', { i, para: i + 1 })}>descer</Botao>
                <Botao mini tipo="perigo" onClick={() => setTirar({ i, nome: t.nome })}>remover</Botao>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>acrescentar</h3>
      <div className="form">
        <Campo rotulo="link do github, link do script ou o comando irm inteiro"
          placeholder="https://github.com/dono/projeto"
          value={url}
          onChange={e => { setUrl(e.target.value); if (!e.target.value.trim()) { setAchado(null); setErroLink(''); ultimo.current = ''; } }}
          onPaste={e => resolver(e.clipboardData.getData('text'))}
          onBlur={() => resolver()} />
        {procurando && <p className="resolvido mudo">procurando o script...</p>}
        {erroLink && <p className="resolvido txt-erro">{erroLink}</p>}
        {achado && <p className="resolvido">script: <code>{achado.url}</code>{achado.origem && <span className="mudo"> ({achado.origem})</span>}</p>}
        <div className="grade-2">
          <Campo rotulo="nome no menu (opcional)" placeholder="preenchido pelo link" value={nome} onChange={e => setNome(e.target.value)} />
          <Campo rotulo="o que faz (opcional)" placeholder="preenchido pelo link" value={desc} onChange={e => setDesc(e.target.value)} />
        </div>
        <div className="acoes">
          <Botao disabled={!url.trim()} onClick={ver}>ver o script</Botao>
          <Botao tipo="pri" disabled={!url.trim() || publicando} onClick={() => publicar()}>{publicando ? 'publicando...' : 'acrescentar e publicar'}</Botao>
        </div>
      </div>

      <Modal titulo="script" aberto={previa !== null} fechar={() => setPrevia(null)}>
        {previa && previa.alertas.length > 0 && <Alertas lista={previa.alertas} />}
        <pre className="previa">{previa?.texto}</pre>
      </Modal>

      <Confirmar aberto={tirar !== null} titulo="remover do kit" botao="remover"
        texto={<>Tirar <b>{tirar?.nome}</b> da opção 6 do kit? Sai do menu dos clientes em até 5 minutos.</>}
        nao={() => setTirar(null)}
        sim={() => { const t = tirar!; setTirar(null); mexer('/api/terceiros/remover', { i: t.i }); }} />

      <Modal titulo="pontos de atenção" aberto={confirmar !== null} fechar={() => setConfirmar(null)}>
        {confirmar && <Alertas lista={confirmar} />}
        <p className="mudo">Isto é só um aviso. A decisão de publicar é sua.</p>
        <div className="acoes">
          <Botao onClick={() => setConfirmar(null)}>cancelar</Botao>
          <Botao tipo="perigo" onClick={() => publicar(true)}>publicar mesmo assim</Botao>
        </div>
      </Modal>
    </Secao>
  );
}

function Alertas({ lista }: { lista: string[] }) {
  return (
    <ul className="alertas">
      {lista.map(a => <li key={a}>{a}</li>)}
    </ul>
  );
}
