import { useDocumentTitle } from '../lib/hooks';
import { Link } from '../lib/router';

/**
 * MODELO de Termos de Uso e Política de Privacidade.
 * Antes de publicar, revise com um advogado e complete os dados da empresa (razão social, CNPJ, contato do encarregado).
 */

export function TermsPage() {
  useDocumentTitle('Termos de Uso');
  return (
    <div className="container narrow section legal">
      <h1>Termos de Uso</h1>
      <p className="muted">Última atualização: [data]. Documento modelo — revisar antes da publicação.</p>
      <h2>1. O que é o Serviço Feito</h2>
      <p>O Serviço Feito é uma plataforma que aproxima pessoas que precisam de serviços (clientes) de pessoas que os oferecem (profissionais). O Serviço Feito não presta os serviços anunciados e não é empregador dos profissionais.</p>
      <h2>2. Cadastro</h2>
      <p>Você deve fornecer informações verdadeiras e mantê-las atualizadas. Profissionais precisam ter 18 anos ou mais e passam por análise antes de aparecer nas buscas. A plataforma pode reprovar, suspender ou desativar cadastros que descumpram estas regras.</p>
      <h2>3. Responsabilidades</h2>
      <p>O profissional é responsável pela qualidade, segurança e legalidade do serviço que presta. O cliente é responsável pelas informações do pedido e pelo pagamento combinado.</p>
      <h2>4. Avaliações</h2>
      <p>Apenas clientes que contrataram e tiveram o serviço concluído podem avaliar. Avaliações ofensivas, falsas ou com dados pessoais podem ser moderadas. Profissionais não podem editar ou excluir avaliações.</p>
      <h2>5. Condutas proibidas</h2>
      <p>É proibido usar a plataforma para fraudes, assédio, discriminação, oferta de serviços ilegais ou para coletar dados de outros usuários.</p>
      <h2>6. Contato</h2>
      <p>[e-mail de suporte] · [razão social e CNPJ]</p>
      <p>
        Veja também a <Link to="/privacidade">Política de Privacidade</Link>.
      </p>
    </div>
  );
}

export function PrivacyPage() {
  useDocumentTitle('Política de Privacidade');
  return (
    <div className="container narrow section legal">
      <h1>Política de Privacidade</h1>
      <p className="muted">Última atualização: [data]. Documento modelo — revisar antes da publicação (LGPD, Lei 13.709/2018).</p>
      <h2>1. Dados que coletamos</h2>
      <p>Nome, e-mail, telefone, endereço e, para profissionais, CPF e data de nascimento. Também registramos dados de uso necessários à segurança, como endereço IP e data de acesso.</p>
      <h2>2. Para que usamos</h2>
      <p>Para criar e proteger sua conta, verificar profissionais, permitir buscas e contratações, enviar avisos sobre seus pedidos e cumprir obrigações legais.</p>
      <h2>3. O que fica público</h2>
      <p>No perfil do profissional aparecem apenas nome, foto, profissão, cidade, bairros atendidos, serviços, fotos de trabalhos e avaliações. CPF, telefone, e-mail e endereço completo nunca são exibidos publicamente.</p>
      <h2>4. Segurança</h2>
      <p>Senhas são guardadas com criptografia irreversível e o CPF é armazenado criptografado. O acesso de administradores a dados pessoais é registrado.</p>
      <h2>5. Seus direitos</h2>
      <p>Você pode pedir acesso, correção, portabilidade ou exclusão dos seus dados, e revogar consentimentos, pelo contato abaixo. Alguns dados podem ser mantidos pelo prazo exigido em lei.</p>
      <h2>6. Encarregado de dados (DPO)</h2>
      <p>[nome] · [e-mail]</p>
    </div>
  );
}
