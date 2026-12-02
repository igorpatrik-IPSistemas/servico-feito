import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden">
  <tr><td style="background:#1d4ed8;color:#ffffff;padding:20px 28px;font-size:20px;font-weight:bold">Serviço Feito</td></tr>
  <tr><td style="padding:28px"><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>${bodyHtml}</td></tr>
  <tr><td style="padding:16px 28px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb">Encontre. Contrate. Avalie.<br>Você recebeu este e-mail porque possui uma conta no Serviço Feito.</td></tr>
  </table></td></tr></table></body></html>`;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  private readonly from: string;
  private readonly isProduction: boolean;

  constructor(private readonly config: ConfigService) {
    this.from = config.get<string>('MAIL_FROM') ?? 'Serviço Feito <nao-responda@servicofeito.com.br>';
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
    const host = config.get<string>('SMTP_HOST');
    if (host) {
      const user = config.get<string>('SMTP_USER');
      this.transporter = nodemailer.createTransport({
        host,
        port: Number(config.get<string>('SMTP_PORT') ?? 587),
        secure: config.get<string>('SMTP_SECURE') === 'true',
        auth: user ? { user, pass: config.get<string>('SMTP_PASS') } : undefined,
      });
    }
  }

  async send(to: string, subject: string, html: string, text: string): Promise<void> {
    if (!this.transporter) {
      // Sem SMTP: em desenvolvimento mostra o conteúdo no log; em produção, só avisa.
      this.logger.warn(
        this.isProduction
          ? `SMTP não configurado — e-mail "${subject}" não enviado.`
          : `SMTP não configurado — e-mail para ${to}\nAssunto: ${subject}\n${text}`,
      );
      return;
    }
    try {
      await this.transporter.sendMail({ from: this.from, to, subject, html, text });
    } catch (error) {
      // Falha de e-mail não deve derrubar a operação principal.
      this.logger.error(`Falha ao enviar e-mail "${subject}": ${(error as Error).message}`);
    }
  }

  async sendPasswordReset(to: string, name: string, link: string, minutes: number) {
    const html = layout(
      'Redefinição de senha',
      `<p>Olá, ${escapeHtml(name)}.</p>
       <p>Recebemos um pedido para redefinir a senha da sua conta. O link vale por ${minutes} minutos:</p>
       <p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Criar nova senha</a></p>
       <p style="font-size:13px;color:#6b7280">Se você não fez esse pedido, ignore este e-mail. Sua senha atual continua valendo.</p>`,
    );
    const text = `Olá, ${name}. Para redefinir sua senha, acesse (válido por ${minutes} minutos): ${link}\nSe você não fez esse pedido, ignore este e-mail.`;
    await this.send(to, 'Redefinição de senha — Serviço Feito', html, text);
  }

  async sendWelcome(to: string, name: string, isProfessional: boolean) {
    const extra = isProfessional
      ? '<p>Seu cadastro de profissional foi recebido e passará por análise da nossa equipe. Avisaremos assim que for aprovado. Enquanto isso, você já pode completar seu perfil, serviços e horários.</p>'
      : '<p>Agora você já pode buscar profissionais na sua cidade, conversar e contratar com segurança.</p>';
    const html = layout(`Bem-vindo(a), ${name}!`, `<p>Sua conta no Serviço Feito foi criada.</p>${extra}`);
    const text = `Bem-vindo(a), ${name}! Sua conta no Serviço Feito foi criada.`;
    await this.send(to, 'Bem-vindo(a) ao Serviço Feito', html, text);
  }

  async sendStatusNotice(to: string, name: string, title: string, message: string) {
    const html = layout(title, `<p>Olá, ${escapeHtml(name)}.</p><p>${escapeHtml(message)}</p>`);
    await this.send(to, `${title} — Serviço Feito`, html, `Olá, ${name}. ${message}`);
  }
}

@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
