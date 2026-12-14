/**
 * Aba "Imagens" do cadastro de produto: até 4 fotos, em 4 cards.
 *
 * Grava na hora em que a foto é enviada/removida (não espera o "Salvar" do cadastro).
 * A foto 1 é a principal (a que aparece na venda e no portal do cliente).
 * O navegador prepara a foto antes de enviar: reduz para até 1600 px (WEBP, ou JPEG se o
 * navegador não gerar WEBP) e cria a miniatura de 400 px. O servidor só confere e grava.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ImagePlus,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ExternalLink,
} from 'lucide-react';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';

interface Foto {
  ordem: number;
  url: string;
  miniatura: string;
  externa: boolean;
  arquivo: string | null;
  tamanho: number | null;
  largura: number | null;
  altura: number | null;
  criado_por: string | null;
  criado_em: string | null;
}

const MAX_FOTOS = 4;
const MAX_MB = 10;
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'];

const kb = (n: number | null) =>
  n == null ? '' : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

interface FotoPreparada {
  foto: Blob;
  miniatura: Blob;
  largura: number;
  altura: number;
  ext: string;
}

async function gerar(bmp: ImageBitmap, lado: number, tipo: string, qualidade: number) {
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * escala));
  canvas.height = Math.max(1, Math.round(bmp.height * escala));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  if (tipo === 'image/jpeg') {
    // JPEG não tem transparência: fundo branco em vez de preto
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, tipo, qualidade));
  if (!blob) throw new Error('blob');
  return { blob, largura: canvas.width, altura: canvas.height };
}

/** Reduz a foto (até 1600 px) e gera a miniatura (400 px) no navegador. Null se não for imagem. */
async function prepararFoto(arquivo: File): Promise<FotoPreparada | null> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  try {
    let tipo = 'image/webp';
    let g = await gerar(bmp, 1600, tipo, 0.85);
    if (g.blob.type !== 'image/webp') {
      // navegador sem WEBP (Safari antigo) → JPEG
      tipo = 'image/jpeg';
      g = await gerar(bmp, 1600, tipo, 0.88);
    }
    const mini = await gerar(bmp, 400, tipo, 0.8);
    return {
      foto: g.blob,
      miniatura: mini.blob,
      largura: g.largura,
      altura: g.altura,
      ext: tipo === 'image/webp' ? 'webp' : 'jpg',
    };
  } catch {
    return null;
  } finally {
    bmp.close();
  }
}

async function lerResposta(resp: Response): Promise<{ fotos?: Foto[]; erro?: string }> {
  const texto = await resp.text();
  try {
    const j = JSON.parse(texto);
    if (!resp.ok) return { erro: j.erro || j.error || `Erro ${resp.status}` };
    return j;
  } catch {
    if (resp.status === 413) return { erro: 'A foto é maior do que o servidor aceita.' };
    return { erro: resp.ok ? 'Resposta inválida do servidor.' : `Erro ${resp.status} no servidor.` };
  }
}

/** Prepara e envia uma foto (acrescenta, ou troca a da posição ordemTrocar). */
async function enviarUmaFoto(
  codprod: string,
  arq: File,
  ordemTrocar: number | null,
): Promise<{ fotos?: Foto[]; erro?: string }> {
  const p = await prepararFoto(arq);
  if (!p) return { erro: `"${arq.name}" não pôde ser aberto como imagem.` };
  const corpo = new FormData();
  corpo.append('codprod', codprod);
  if (ordemTrocar != null) corpo.append('ordem', String(ordemTrocar));
  corpo.append('nome', arq.name);
  corpo.append('largura', String(p.largura));
  corpo.append('altura', String(p.altura));
  corpo.append('arquivo', p.foto, `foto.${p.ext}`);
  corpo.append('miniatura', p.miniatura, `miniatura.${p.ext}`);
  try {
    return await lerResposta(await fetch('/api/produtos/imagens', { method: 'POST', body: corpo }));
  } catch {
    return { erro: 'Falha de comunicação com o servidor.' };
  }
}

/**
 * Cadastro novo: envia, na ordem, as fotos escolhidas antes de o produto existir.
 * Devolve null se todas foram, ou a mensagem do primeiro erro.
 */
export async function enviarFotosPendentes(codprod: string, arquivos: File[]): Promise<string | null> {
  for (const arq of arquivos.slice(0, MAX_FOTOS)) {
    const r = await enviarUmaFoto(codprod, arq, null);
    if (r.erro) return r.erro;
  }
  return null;
}

interface Props {
  /** Produto já gravado: as fotos vão para o servidor na hora. */
  codprod?: string;
  /**
   * Cadastro novo (ainda sem código): as fotos ficam só na tela e são enviadas depois que
   * o produto for salvo (enviarFotosPendentes).
   */
  pendentes?: File[];
  onPendentesChange?: (arquivos: File[]) => void;
}

const ImagensProduto: React.FC<Props> = ({ codprod = '', pendentes, onPendentesChange }) => {
  const modoLocal = !codprod && !!onPendentesChange;
  const [fotosServidor, setFotos] = useState<Foto[]>([]);
  const [carregando, setCarregando] = useState(!modoLocal);

  // fotos do cadastro novo: só na tela, exibidas por URL local do navegador
  const urlsLocais = useMemo(
    () => (modoLocal ? (pendentes || []).map((a) => URL.createObjectURL(a)) : []),
    [modoLocal, pendentes],
  );
  useEffect(() => () => urlsLocais.forEach((u) => URL.revokeObjectURL(u)), [urlsLocais]);
  const fotos: Foto[] = modoLocal
    ? (pendentes || []).map((a, i) => ({
        ordem: i + 1,
        url: urlsLocais[i],
        miniatura: urlsLocais[i],
        externa: false,
        arquivo: a.name,
        tamanho: a.size,
        largura: null,
        altura: null,
        criado_por: null,
        criado_em: 'a enviar ao salvar',
      }))
    : fotosServidor;
  /** posição ocupada pela operação em andamento ('novo' = foto sendo acrescentada) */
  const [ocupado, setOcupado] = useState<number | 'novo' | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [ampliada, setAmpliada] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const trocarOrdem = useRef<number | null>(null);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const carregar = useCallback(async () => {
    if (!codprod) return;
    setCarregando(true);
    try {
      const r = await lerResposta(await fetch(`/api/produtos/imagens?codprod=${encodeURIComponent(codprod)}`));
      if (r.erro) mostrarAlerta({ titulo: 'Fotos do produto', mensagem: r.erro, tipo: 'danger' });
      else setFotos(r.fotos || []);
    } catch {
      mostrarAlerta({ titulo: 'Fotos do produto', mensagem: 'Não foi possível carregar as fotos.', tipo: 'danger' });
    } finally {
      setCarregando(false);
    }
  }, [codprod]);

  useEffect(() => {
    setFotos([]);
    setAmpliada(null);
    carregar();
  }, [carregar]);

  const enviar = useCallback(
    async (arquivos: File[], ordemTrocar: number | null) => {
      const validos = arquivos.filter((a) => TIPOS.includes(a.type));
      if (validos.length < arquivos.length) {
        mostrarAlerta({
          titulo: 'Arquivo não aceito',
          mensagem: 'Envie só imagens JPG, PNG, WEBP, GIF ou BMP.',
          tipo: 'warning',
        });
      }
      const grandes = validos.filter((a) => a.size > MAX_MB * 1024 * 1024);
      if (grandes.length) {
        mostrarAlerta({ titulo: 'Foto muito grande', mensagem: `Cada foto pode ter até ${MAX_MB} MB.`, tipo: 'warning' });
      }
      let fila = validos.filter((a) => a.size <= MAX_MB * 1024 * 1024);
      if (!fila.length) return;

      if (ordemTrocar == null) {
        const livres = MAX_FOTOS - fotos.length;
        if (livres <= 0) {
          mostrarAlerta({
            titulo: 'Limite de fotos',
            mensagem: `O produto já tem ${MAX_FOTOS} fotos. Troque ou remova uma delas.`,
            tipo: 'warning',
          });
          return;
        }
        if (fila.length > livres) {
          mostrarAlerta({
            titulo: 'Limite de fotos',
            mensagem: `Só cabem mais ${livres} foto(s); as primeiras ${livres} foram enviadas.`,
            tipo: 'warning',
          });
          fila = fila.slice(0, livres);
        }
      } else {
        fila = fila.slice(0, 1);
      }

      if (modoLocal) {
        // só confere se abre como imagem; o envio acontece ao salvar o produto
        const ok: File[] = [];
        for (const arq of fila) {
          try {
            (await createImageBitmap(arq)).close();
            ok.push(arq);
          } catch {
            mostrarAlerta({
              titulo: 'Foto não aceita',
              mensagem: `"${arq.name}" não pôde ser aberto como imagem.`,
              tipo: 'danger',
            });
          }
        }
        if (!ok.length) return;
        const lista = [...(pendentes || [])];
        if (ordemTrocar != null) lista[ordemTrocar - 1] = ok[0];
        else lista.push(...ok);
        onPendentesChange?.(lista.slice(0, MAX_FOTOS));
        return;
      }

      for (const arq of fila) {
        setOcupado(ordemTrocar ?? 'novo');
        try {
          const r = await enviarUmaFoto(codprod, arq, ordemTrocar);
          if (r.erro) {
            mostrarAlerta({ titulo: 'Não foi possível enviar a foto', mensagem: r.erro, tipo: 'danger' });
            break;
          }
          setFotos(r.fotos || []);
        } finally {
          setOcupado(null);
        }
      }
    },
    [codprod, fotos.length, modoLocal, pendentes, onPendentesChange],
  );

  const alterar = async (metodo: 'PUT' | 'DELETE', ordem: number) => {
    if (modoLocal) {
      const lista = [...(pendentes || [])];
      const [item] = lista.splice(ordem - 1, 1);
      if (item && metodo === 'PUT') lista.unshift(item);
      onPendentesChange?.(lista);
      return;
    }
    setOcupado(ordem);
    try {
      const resp =
        metodo === 'PUT'
          ? await fetch('/api/produtos/imagens', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ codprod, ordem }),
            })
          : await fetch(`/api/produtos/imagens?codprod=${encodeURIComponent(codprod)}&ordem=${ordem}`, {
              method: 'DELETE',
            });
      const r = await lerResposta(resp);
      if (r.erro) {
        mostrarAlerta({ titulo: 'Fotos do produto', mensagem: r.erro, tipo: 'danger' });
        carregar();
      } else setFotos(r.fotos || []);
    } catch {
      mostrarAlerta({ titulo: 'Fotos do produto', mensagem: 'Falha de comunicação com o servidor.', tipo: 'danger' });
    } finally {
      setOcupado(null);
    }
  };

  const remover = (f: Foto) =>
    pedirConfirmacao(() => alterar('DELETE', f.ordem), {
      title: 'Remover foto',
      message:
        f.ordem === 1 && fotos.length > 1
          ? 'Remover a foto principal? A foto 2 passa a ser a principal.'
          : `Remover a foto ${f.ordem} do produto?`,
      type: 'danger',
      confirmText: 'Sim, remover',
    });

  const escolher = (ordemTrocar: number | null) => {
    if (ocupado != null) return;
    trocarOrdem.current = ordemTrocar;
    if (inputRef.current) {
      inputRef.current.multiple = ordemTrocar == null;
      inputRef.current.value = '';
      inputRef.current.click();
    }
  };

  // Ctrl+V com imagem copiada (print, foto do site do fabricante) acrescenta uma foto
  useEffect(() => {
    const colar = (e: ClipboardEvent) => {
      const arqs = Array.from(e.clipboardData?.files || []).filter((a) => a.type.startsWith('image/'));
      if (!arqs.length || ocupado != null || ampliada != null) return;
      e.preventDefault();
      enviar(arqs, null);
    };
    window.addEventListener('paste', colar);
    return () => window.removeEventListener('paste', colar);
  }, [enviar, ocupado, ampliada]);

  const soltar = (e: React.DragEvent, ordemTrocar: number | null) => {
    e.preventDefault();
    setArrastando(null);
    if (ocupado != null) return;
    const arqs = Array.from(e.dataTransfer.files || []);
    if (arqs.length) enviar(arqs, ordemTrocar);
  };

  if (!codprod && !modoLocal) {
    return <p className="p-4 text-sm text-gray-500">Salve o produto antes de cadastrar as fotos.</p>;
  }

  const slots = Array.from({ length: MAX_FOTOS }, (_, i) => fotos.find((f) => f.ordem === i + 1) || null);
  const proximoLivre = fotos.length + 1;

  return (
    <div className="p-2">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">Fotos do produto</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Até {MAX_FOTOS} fotos · JPG, PNG ou WEBP até {MAX_MB} MB · a foto 1 é a principal (aparece na venda e no
            portal). Clique, arraste o arquivo para o card ou cole com Ctrl+V.{' '}
            {modoLocal
              ? 'As fotos são enviadas quando o produto for salvo.'
              : 'Grava na hora, sem precisar salvar o cadastro.'}
          </p>
        </div>
        <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
          {fotos.length} de {MAX_FOTOS}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={TIPOS.join(',')}
        className="hidden"
        onChange={(e) => {
          const arqs = Array.from(e.target.files || []);
          if (arqs.length) enviar(arqs, trocarOrdem.current);
        }}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {slots.map((f, i) => {
          const ordem = i + 1;
          const emAndamento = ocupado === ordem || (ocupado === 'novo' && ordem === proximoLivre);
          const sobre = arrastando === ordem;

          if (!f) {
            const ativo = ordem === proximoLivre;
            return (
              <button
                key={`vazio-${ordem}`}
                type="button"
                disabled={carregando || ocupado != null}
                onClick={() => escolher(null)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setArrastando(ordem);
                }}
                onDragLeave={() => setArrastando(null)}
                onDrop={(e) => soltar(e, null)}
                className={`flex aspect-square flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-sm transition-colors ${
                  sobre
                    ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : ativo
                      ? 'border-gray-300 text-gray-600 hover:border-blue-400 hover:bg-blue-50/50 dark:border-zinc-600 dark:text-gray-300 dark:hover:bg-zinc-800'
                      : 'border-gray-200 text-gray-400 hover:border-gray-300 dark:border-zinc-700 dark:text-gray-500'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {emAndamento ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
                    <span>Enviando…</span>
                  </>
                ) : carregando ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <>
                    <ImagePlus className="h-8 w-8" />
                    <span className="font-medium">{ordem === 1 ? 'Adicionar foto principal' : 'Adicionar foto'}</span>
                    <span className="text-xs">Foto {ordem}</span>
                  </>
                )}
              </button>
            );
          }

          return (
            <div
              key={`foto-${f.ordem}-${f.url}`}
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(ordem);
              }}
              onDragLeave={() => setArrastando(null)}
              onDrop={(e) => soltar(e, ordem)}
              className={`flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm dark:bg-zinc-800 ${
                sobre ? 'border-blue-500 ring-2 ring-blue-300' : 'border-gray-200 dark:border-zinc-700'
              }`}
            >
              <div className="relative aspect-square bg-gray-50 dark:bg-zinc-900">
                <button
                  type="button"
                  className="group h-full w-full"
                  onClick={() => setAmpliada(f.ordem)}
                  title="Ampliar"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.miniatura} alt={`Foto ${f.ordem}`} className="h-full w-full object-contain p-2" />
                  <span className="absolute right-2 bottom-2 hidden rounded bg-black/60 p-1 text-white group-hover:block">
                    <Maximize2 className="h-4 w-4" />
                  </span>
                </button>
                <span
                  className={`absolute top-2 left-2 flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ${
                    f.ordem === 1 ? 'bg-amber-400 text-amber-950' : 'bg-gray-700/80 text-white'
                  }`}
                >
                  {f.ordem === 1 && <Star className="h-3 w-3 fill-current" />}
                  {f.ordem === 1 ? 'Principal' : `Foto ${f.ordem}`}
                </span>
                {f.externa && (
                  <span
                    className="absolute top-2 right-2 rounded bg-gray-200 px-2 py-0.5 text-[10px] font-medium text-gray-700"
                    title="Foto antiga vinda do sistema anterior (link externo)"
                  >
                    link antigo
                  </span>
                )}
                {emAndamento && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-black/60">
                    <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
                  </div>
                )}
              </div>

              <div className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500 dark:border-zinc-700 dark:text-gray-400">
                <div className="truncate" title={f.arquivo || ''}>
                  {f.externa ? 'Sistema anterior' : f.arquivo || '—'}
                </div>
                <div className="truncate">
                  {[f.largura && f.altura ? `${f.largura}×${f.altura}` : '', kb(f.tamanho), f.criado_por, f.criado_em]
                    .filter(Boolean)
                    .join(' · ') || ' '}
                </div>
              </div>

              <div className="flex items-center gap-1 border-t border-gray-100 px-2 py-1.5 dark:border-zinc-700">
                <button
                  type="button"
                  disabled={ocupado != null}
                  onClick={() => escolher(f.ordem)}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-zinc-700"
                  title="Trocar esta foto por outra"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Trocar
                </button>
                {f.ordem !== 1 && (
                  <button
                    type="button"
                    disabled={ocupado != null}
                    onClick={() => alterar('PUT', f.ordem)}
                    className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-zinc-700"
                    title="Passar esta foto para a posição 1"
                  >
                    <Star className="h-3.5 w-3.5" /> Principal
                  </button>
                )}
                <button
                  type="button"
                  disabled={ocupado != null}
                  onClick={() => remover(f)}
                  className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                  title="Remover foto"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {ampliada != null &&
        typeof document !== 'undefined' &&
        createPortal(
          <Ampliar fotos={fotos} ordem={ampliada} onMudar={setAmpliada} onFechar={() => setAmpliada(null)} />,
          document.body,
        )}
      {ConfirmacaoSalvarModal}
    </div>
  );
};

function Ampliar({
  fotos,
  ordem,
  onMudar,
  onFechar,
}: {
  fotos: Foto[];
  ordem: number;
  onMudar: (o: number) => void;
  onFechar: () => void;
}) {
  const idx = Math.max(0, fotos.findIndex((f) => f.ordem === ordem));
  const f = fotos[idx];
  const ir = useCallback(
    (d: number) => {
      if (fotos.length < 2) return;
      onMudar(fotos[(idx + d + fotos.length) % fotos.length].ordem);
    },
    [fotos, idx, onMudar],
  );

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onFechar();
      } else if (e.key === 'ArrowRight') ir(1);
      else if (e.key === 'ArrowLeft') ir(-1);
    };
    // captura: o Esc não deve fechar também o modal do produto
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [ir, onFechar]);

  if (!f) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/85" onClick={onFechar}>
      <div className="flex items-center justify-between px-4 py-3 text-sm text-white" onClick={(e) => e.stopPropagation()}>
        <span>
          {f.ordem === 1 ? 'Foto principal' : `Foto ${f.ordem}`} · {idx + 1} de {fotos.length}
        </span>
        <div className="flex items-center gap-2">
          <a
            href={f.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 rounded px-2 py-1 hover:bg-white/10"
            title="Abrir em outra aba"
          >
            <ExternalLink className="h-4 w-4" /> Abrir
          </a>
          <button type="button" onClick={onFechar} className="rounded p-1 hover:bg-white/10" title="Fechar (Esc)">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14 pb-6">
        {fotos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              ir(-1);
            }}
            className="absolute left-3 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            title="Anterior (←)"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={f.url}
          alt={`Foto ${f.ordem}`}
          className="max-h-full max-w-full rounded bg-white object-contain"
          onClick={(e) => e.stopPropagation()}
        />
        {fotos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              ir(1);
            }}
            className="absolute right-3 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            title="Próxima (→)"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}

export default ImagensProduto;
