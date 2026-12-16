import nodemailer from 'nodemailer';
import { getSmtpConfigWithFallback } from './smtpConfig';

// Função auxiliar para criar transporter dinâmico
async function createTransporter() {
  const config = await getSmtpConfigWithFallback();
  
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    tls: {
      rejectUnauthorized: false
    }
  });
}

/** Envio com destinatários múltiplos, cópia e anexos em memória (ex.: XML e PDF do embarque). */
export async function enviarEmail(p: {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; content: Buffer | string; contentType?: string }[];
}) {
  const transporter = await createTransporter();
  const config = await getSmtpConfigWithFallback();
  return transporter.sendMail({
    from: `"${config.fromName}" <${config.fromEmail}>`,
    to: p.to.join(', '),
    cc: p.cc?.length ? p.cc.join(', ') : undefined,
    subject: p.subject,
    text: p.text,
    html: p.html,
    attachments: p.attachments,
  });
}

// Função para enviar e-mail
export async function enviarEmailComAnexos(
  destinatario: string,
  assunto: string,
  corpo: string,
  anexos: { filename: string; path: string }[]
) {
  try {
    const transporter = await createTransporter();
    const config = await getSmtpConfigWithFallback();

    const info = await transporter.sendMail({
      from: `"${config.fromName}" <${config.fromEmail}>`, 
      to: destinatario,
      subject: assunto,
      text: corpo,
      attachments: anexos,
    });

    console.log('E-mail enviado: %s', info.messageId);
    return info;
  } catch (error) {
    console.error('Erro ao enviar e-mail:', error);
    throw error;
  }
}
