/**
 * E-mails do Portal do Cliente. Usa a conta SMTP do sistema (tela SMTP).
 * PORTAL_EMAIL_PASTA: em teste, grava o e-mail num arquivo dessa pasta em vez de enviar.
 */
import fs from 'fs';
import path from 'path';
import { enviarEmail } from '@/lib/emailService';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Email {
  titulo: string;
  paragrafos: string[];
  codigo?: string;
  botao?: { texto: string; url: string };
  rodape?: string;
}

function html(e: Email) {
  const p = e.paragrafos.map((t) => `<p style="margin:0 0 14px;line-height:1.6">${esc(t)}</p>`).join('');
  const codigo = e.codigo
    ? `<p style="margin:20px 0;font-size:32px;font-weight:700;letter-spacing:8px;color:#1d3050">${esc(e.codigo)}</p>`
    : '';
  const botao = e.botao
    ? `<p style="margin:22px 0"><a href="${esc(e.botao.url)}" style="background:#2f4972;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:8px;display:inline-block">${esc(e.botao.texto)}</a></p>
       <p style="margin:0 0 14px;font-size:12px;color:#687986">Se o botão não abrir, copie este endereço no navegador:<br>${esc(e.botao.url)}</p>`
    : '';
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f6f8fa;padding:28px 12px;font-family:Arial,sans-serif;font-size:15px;color:#192c3b">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5eaee;border-radius:12px;padding:28px">
<p style="margin:0 0 18px;font-weight:700;color:#2f4972">MELO · Portal do Cliente</p>
<h1 style="margin:0 0 16px;font-size:21px">${esc(e.titulo)}</h1>${p}${codigo}${botao}
${e.rodape ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e5eaee;font-size:12px;color:#687986;line-height:1.6">${esc(e.rodape)}</p>` : ''}
</div></body></html>`;
}

function texto(e: Email) {
  return [e.titulo, '', ...e.paragrafos, e.codigo ?? '', e.botao ? `${e.botao.texto}: ${e.botao.url}` : '', e.rodape ?? '']
    .filter((l, i) => l || i === 1)
    .join('\n');
}

async function enviar(para: string, e: Email) {
  const pasta = process.env.PORTAL_EMAIL_PASTA?.trim();
  if (pasta) {
    await fs.promises.mkdir(pasta, { recursive: true });
    const nome = `${Date.now()}_${para.replace(/[^a-z0-9]/gi, '_')}`;
    await fs.promises.writeFile(path.join(pasta, `${nome}.html`), html(e), 'utf8');
    await fs.promises.writeFile(path.join(pasta, `${nome}.txt`), texto(e), 'utf8');
    return;
  }
  await enviarEmail({ to: [para], subject: `${e.titulo} — Portal do Cliente Melo`, text: texto(e), html: html(e) });
}

export const emailConvite = (para: string, d: { empresa: string; url: string; venceEm: string }) =>
  enviar(para, {
    titulo: 'Ative o acesso da sua empresa',
    paragrafos: [
      `A Melo Distribuidora convidou ${d.empresa} para usar o Portal do Cliente: comprar com a sua tabela de preço, acompanhar pedidos e baixar boletos e notas.`,
      `Confira os dados e crie a sua senha. O link é só seu, funciona uma vez e vale até ${d.venceEm}.`,
    ],
    botao: { texto: 'Ativar meu acesso', url: d.url },
    rodape: 'Não esperava este convite? Ignore este e-mail ou fale com o seu vendedor.',
  });

export const emailCodigo = (para: string, codigo: string) =>
  enviar(para, {
    titulo: 'Seu código de verificação',
    paragrafos: ['Digite este código para entrar no portal. Ele vale 10 minutos e só uma vez.'],
    codigo,
    rodape: 'A Melo nunca pede este código por telefone ou WhatsApp. Se não foi você, troque a sua senha.',
  });

export const emailNovaSenha = (para: string, url: string) =>
  enviar(para, {
    titulo: 'Criar uma nova senha',
    paragrafos: ['Recebemos um pedido para trocar a senha do seu acesso. O link vale 1 hora e funciona uma vez.'],
    botao: { texto: 'Criar nova senha', url },
    rodape: 'Se não foi você, ignore este e-mail: a senha atual continua valendo.',
  });

export const emailLiberado = (para: string, d: { nome: string; empresa: string; url: string }) =>
  enviar(para, {
    titulo: 'Seu acesso foi liberado',
    paragrafos: [`Olá, ${d.nome}. O acesso de ${d.empresa} ao Portal do Cliente já está ativo. Entre com o e-mail (ou CNPJ) e a senha que você criou.`],
    botao: { texto: 'Entrar no portal', url: d.url },
  });

export const emailRecusado = (para: string, motivo: string) =>
  enviar(para, {
    titulo: 'Seu acesso não foi liberado',
    paragrafos: [`Motivo: ${motivo}`, 'Para resolver, fale com o seu vendedor.'],
  });

export const emailMaisInformacoes = (para: string, pergunta: string) =>
  enviar(para, {
    titulo: 'Falta uma informação para liberar o seu acesso',
    paragrafos: [pergunta, 'Responda ao seu vendedor ou à Melo para continuarmos a liberação.'],
  });
