import { useCallback, useEffect, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao, useConsole } from '../console';
import { ChatIA, PainelIA } from '../ia';
import { TesteWindows } from '../teste';
import type { ScriptProprio } from '../tipos';
import { Alertas, Botao, Cabecalho, Campo, Confirmar, Modal } from '../ui';

type Aberto = { nome: string; codigo: string; original: string; novo: boolean };

export default function Scripts() {
  const acao = useAcao();
  const { log } = useConsole();
  const [lista, setLista] = useState<ScriptProprio[]>([]);
  const [ab, setAb] = useState<Aberto | null>(null);
  const [alertas, setAlertas] = useState<string[] | null>(null);
  const [apagar, setApagar] = useState(false);
  const [importar, setImportar] = useState(false);
  const [link, setLink] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [chat, setChat] = useState(false);

  const carregar = useCallback(() => pegar<ScriptProprio[]>('/api/scripts').then(setLista, e => log(e.message, 'erro')), [log]);
  useEffect(() => { carregar(); }, [carregar]);

  const abrir = async (nome: string) => {
    const r = await acao(() => pegar<{ codigo: string }>(`/api/scripts/ler?nome=${encodeURIComponent(nome)}`), () => '');
    if (r) setAb({ nome, codigo: r.codigo, original: r.codigo, novo: false });
  };
  const mudou = ab && (ab.novo || ab.codigo !== ab.original);

  const salvar = async (confirmado = false) => {
    if (!ab) return;
    setSalvando(true); setAlertas(null);
    try {
      const r = await enviar<{ msg: string; scripts: ScriptProprio[] }>('/api/scripts/salvar', { nome: ab.nome, codigo: ab.codigo, confirmado });
      setLista(r.scripts); setAb({ ...ab, nome: ab.nome.toLowerCase(), original: ab.codigo, novo: false }); log(`${ab.nome}: ${r.msg}`);
    } catch (e) {
      const err = e as Error & { status?: number; dados?: { alertas?: string[] } };
      if (err.status === 409 && err.dados?.alertas) setAlertas(err.dados.alertas);
      else log(err.message, 'erro');
    }
    setSalvando(false);
  };

  const fazerImportar = async () => {
    const r = await acao(() => enviar<{ nome: string; codigo: string; url: string; aviso: string }>('/api/scripts/importar', { url: link }),
      r => `copiado de ${r.url}: revise, mude o que quiser e salve`);
    if (r) { setAb({ nome: r.nome, codigo: r.codigo, original: '', novo: true }); setImportar(false); setLink(''); if (r.aviso) log(r.aviso, 'erro'); }
  };

  return (
    <>
      <Cabecalho comando="scripts" descricao="scripts seus, guardados em scripts/ no repositório e usados pelo menu do kit">
        <Botao onClick={() => setImportar(true)}>copiar de um link</Botao>
        <Botao onClick={() => { setAb({ nome: 'novo-script.ps1', codigo: '', original: '', novo: true }); setChat(true); }}>criar com ia</Botao>
        <Botao tipo="pri" onClick={() => setAb({ nome: 'novo-script.ps1', codigo: '# o que este script faz\n', original: '', novo: true })}>novo script</Botao>
      </Cabecalho>

      <div className="dividido largo">
        <table className="tabela clicavel">
          <thead><tr><th>script</th><th>usado no menu</th></tr></thead>
          <tbody>
            {!lista.length && <tr><td colSpan={2} className="mudo">nenhum script ainda: crie um ou copie de um link</td></tr>}
            {lista.map(s => (
              <tr key={s.nome} className={ab?.nome === s.nome ? 'sel' : ''} onClick={() => abrir(s.nome)}>
                <td>{s.nome}<div className="mudo">{(s.tamanho / 1024).toFixed(1)} KB</div></td>
                <td className="mudo">{s.usado_em.length ? s.usado_em.join('; ') : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {ab ? (
          <aside className="ficha">
            <div className="grade-2">
              <Campo rotulo={ab.novo ? 'nome do arquivo' : 'arquivo'} value={ab.nome} disabled={!ab.novo}
                onChange={e => setAb({ ...ab, nome: e.target.value })} />
              <div className="campo"><span>endereço no kit</span><code className="caminho">bmsm.uk/s/scripts/{ab.nome}</code></div>
            </div>
            <label className="campo">
              <span>código {mudou && <b className="txt-alerta">· não salvo</b>}</span>
              <textarea className="editor" value={ab.codigo} spellCheck={false}
                onChange={e => setAb({ ...ab, codigo: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Tab') {   // tab insere 4 espacos em vez de sair do campo
                    e.preventDefault();
                    const t = e.currentTarget, i = t.selectionStart;
                    setAb({ ...ab, codigo: ab.codigo.slice(0, i) + '    ' + ab.codigo.slice(t.selectionEnd) });
                    requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = i + 4; });
                  }
                  if (e.key === 's' && e.ctrlKey) { e.preventDefault(); if (mudou) salvar(); }
                }} />
            </label>
            <p className="ajuda">O repositório é público: nunca ponha senha ou chave aqui. Ctrl+S salva.</p>
            <div className="acoes">
              <Botao tipo="pri" disabled={!mudou || salvando} onClick={() => salvar()}>{salvando ? 'publicando...' : 'salvar e publicar'}</Botao>
              {ab.novo ? <Botao onClick={() => setAb(null)}>cancelar</Botao>
                : <Botao disabled={!mudou} onClick={() => setAb({ ...ab, codigo: ab.original })}>desfazer</Botao>}
              {!ab.novo && <Botao tipo="perigo" onClick={() => setApagar(true)}>apagar</Botao>}
            </div>

            {!ab.novo && <><h3>teste</h3><TesteWindows key={'teste:' + ab.nome} alvo={{ script: ab.nome }} sujo={!!mudou} /></>}

            <h3>ia</h3>
            <div className="acoes"><Botao tipo="pri" onClick={() => setChat(true)}>abrir chat com ia</Botao></div>
            <PainelIA key={'ia:' + ab.nome} fonte={{ codigo: ab.codigo }} aplicar={codigo => setAb({ ...ab, codigo })} />
            <ChatIA aberto={chat} fechar={() => setChat(false)} titulo={ab.nome} botaoUsar="levar para o editor"
              carregar={async () => ab.codigo}
              usar={async codigo => { setAb(a => a && { ...a, codigo }); log('código do chat levado ao editor: falta salvar', 'info'); }} />
          </aside>
        ) : <div className="ficha vazia">escolha um script, crie um novo ou copie de um link</div>}
      </div>

      <Modal titulo="copiar script de um link" aberto={importar} fechar={() => setImportar(false)}>
        <p className="mudo">Baixa o script (de um repositório do GitHub, link ou comando irm) para você editar e salvar como seu.
          O kit passa a rodar a sua cópia, não a do site.</p>
        <div className="linha-nota">
          <input autoFocus placeholder="github.com/dono/projeto ou irm https://..." value={link} onChange={e => setLink(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && link.trim() && fazerImportar()} spellCheck={false} />
          <Botao tipo="pri" disabled={!link.trim()} onClick={fazerImportar}>copiar</Botao>
        </div>
      </Modal>

      <Modal titulo="pontos de atenção" aberto={alertas !== null} fechar={() => setAlertas(null)}>
        {alertas && <Alertas lista={alertas} />}
        <p className="mudo">Isto é só um aviso. A decisão de publicar é sua.</p>
        <div className="acoes">
          <Botao onClick={() => setAlertas(null)}>cancelar</Botao>
          <Botao tipo="perigo" onClick={() => salvar(true)}>publicar mesmo assim</Botao>
        </div>
      </Modal>

      <Confirmar aberto={apagar} titulo="apagar script" botao="apagar"
        texto={<>Apagar <b>{ab?.nome}</b> do repositório? Se estiver em uso no menu, o painel avisa e não apaga.</>}
        nao={() => setApagar(false)}
        sim={async () => {
          setApagar(false);
          const r = await acao(() => enviar<{ msg: string; scripts: ScriptProprio[] }>('/api/scripts/apagar', { nome: ab!.nome }));
          if (r) { setLista(r.scripts); setAb(null); }
        }} />
    </>
  );
}
