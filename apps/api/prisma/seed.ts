/**
 * Dados iniciais do Serviço Feito.
 * Idempotente: pode rodar várias vezes (usa upsert por e-mail/slug).
 *   npm run db:seed
 */
import 'dotenv/config';
import { AddressType, AdminLevel, CitySource, PriceType, PrismaClient, ProfessionalStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { encryptValue, hmacValue } from '../src/common/crypto/crypto.util';
import { generateCpf, slugify } from '../src/common/utils/br.util';

const prisma = new PrismaClient();

const ENC_KEY = required('DATA_ENCRYPTION_KEY');
const HASH_KEY = required('DATA_HASH_KEY');

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no .env antes de rodar o seed (npm run keys).`);
  return value;
}

const STATES: [string, string][] = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'],
  ['CE', 'Ceará'], ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'],
  ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
  ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'],
  ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'], ['RS', 'Rio Grande do Sul'],
  ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'],
  ['SE', 'Sergipe'], ['TO', 'Tocantins'],
];

// [nome, UF, código IBGE]
const CITIES: [string, string, string][] = [
  ['Fortaleza', 'CE', '2304400'],
  ['Caucaia', 'CE', '2303709'],
  ['São Paulo', 'SP', '3550308'],
  ['Rio de Janeiro', 'RJ', '3304557'],
  ['Belo Horizonte', 'MG', '3106200'],
  ['Salvador', 'BA', '2927408'],
  ['Recife', 'PE', '2611606'],
  ['Brasília', 'DF', '5300108'],
  ['Curitiba', 'PR', '4106902'],
  ['Porto Alegre', 'RS', '4314902'],
  ['Manaus', 'AM', '1302603'],
  ['Goiânia', 'GO', '5208707'],
];

// [nome, descrição, ícone (nome lucide-icons)]
const CATEGORIES: [string, string, string][] = [
  ['Eletricista', 'Instalações, reparos elétricos, tomadas, quadros e iluminação.', 'zap'],
  ['Encanador', 'Vazamentos, desentupimentos, instalações hidráulicas.', 'droplets'],
  ['Pedreiro', 'Construção, reformas, alvenaria e acabamentos.', 'brick-wall'],
  ['Pintor', 'Pintura residencial e comercial, texturas e reparos.', 'paint-roller'],
  ['Diarista', 'Limpeza residencial por diária.', 'sparkles'],
  ['Faxineira', 'Faxina completa, pós-obra e limpeza pesada.', 'spray-can'],
  ['Jardineiro', 'Jardinagem, poda, paisagismo e manutenção de áreas verdes.', 'flower-2'],
  ['Marceneiro', 'Móveis planejados, consertos e peças sob medida.', 'hammer'],
  ['Montador de móveis', 'Montagem e desmontagem de móveis.', 'wrench'],
  ['Técnico em informática', 'Formatação, redes, manutenção de computadores e notebooks.', 'laptop'],
  ['Técnico em ar-condicionado', 'Instalação, limpeza e manutenção de ar-condicionado.', 'air-vent'],
  ['Mecânico', 'Manutenção e reparo de veículos.', 'car'],
  ['Encanador industrial', 'Tubulações e instalações hidráulicas industriais.', 'factory'],
  ['Chaveiro', 'Abertura de portas, cópias de chaves e troca de fechaduras.', 'key-round'],
  ['Motorista particular', 'Transporte de pessoas com veículo próprio.', 'car-front'],
  ['Personal trainer', 'Treinos personalizados e acompanhamento físico.', 'dumbbell'],
  ['Professor particular', 'Aulas de reforço, idiomas, música e outras matérias.', 'graduation-cap'],
  ['Cabeleireiro', 'Cortes, coloração, escova e tratamentos capilares.', 'scissors'],
  ['Manicure', 'Manicure, pedicure e cuidados com as unhas.', 'hand'],
  ['Designer', 'Design gráfico, identidade visual e materiais digitais.', 'palette'],
  ['Fotógrafo', 'Ensaios, eventos e fotografia de produtos.', 'camera'],
  ['Serviços de manutenção', 'Pequenos reparos e manutenção geral ("marido de aluguel").', 'toolbox'],
  ['Outros serviços', 'Serviços que não se encaixam nas demais categorias.', 'circle-ellipsis'],
];

interface DemoProfessional {
  name: string;
  email: string;
  profession: string;
  headline: string;
  bio: string;
  city: string;
  neighborhood: string;
  categories: string[];
  status: ProfessionalStatus;
  services: { category: string; title: string; description: string; priceType: PriceType; priceCents?: number }[];
}

const DEMO_PROFESSIONALS: DemoProfessional[] = [
  {
    name: 'Carlos Eduardo Lima',
    email: 'carlos.eletricista@demo.servicofeito.local',
    profession: 'Eletricista residencial',
    headline: 'Eletricista há 12 anos — atendimento no mesmo dia',
    bio: 'Trabalho com instalações e reparos elétricos residenciais e comerciais. Orçamento sem compromisso.',
    city: 'Fortaleza',
    neighborhood: 'Aldeota',
    categories: ['Eletricista', 'Serviços de manutenção'],
    status: ProfessionalStatus.APPROVED,
    services: [
      { category: 'Eletricista', title: 'Instalação de tomada ou interruptor', description: 'Instalação ou troca de tomadas e interruptores (material à parte).', priceType: PriceType.FIXED, priceCents: 6000 },
      { category: 'Eletricista', title: 'Troca de quadro de distribuição', description: 'Avaliação e troca completa do quadro elétrico.', priceType: PriceType.ON_QUOTE },
    ],
  },
  {
    name: 'Ana Paula Ribeiro',
    email: 'ana.diarista@demo.servicofeito.local',
    profession: 'Diarista',
    headline: 'Limpeza caprichada, com produtos próprios',
    bio: 'Diárias de limpeza residencial, organização e passadoria.',
    city: 'Fortaleza',
    neighborhood: 'Meireles',
    categories: ['Diarista', 'Faxineira'],
    status: ProfessionalStatus.APPROVED,
    services: [
      { category: 'Diarista', title: 'Diária de limpeza (8h)', description: 'Limpeza completa de casa ou apartamento de até 3 quartos.', priceType: PriceType.FIXED, priceCents: 18000 },
    ],
  },
  {
    name: 'José Raimundo Alves',
    email: 'jose.encanador@demo.servicofeito.local',
    profession: 'Encanador',
    headline: 'Desentupimento e caça-vazamentos',
    bio: 'Atendo emergências hidráulicas, instalação de caixas d’água e aquecedores.',
    city: 'Caucaia',
    neighborhood: 'Centro',
    categories: ['Encanador'],
    status: ProfessionalStatus.APPROVED,
    services: [
      { category: 'Encanador', title: 'Visita técnica + diagnóstico', description: 'Identificação de vazamentos e entupimentos.', priceType: PriceType.HOURLY, priceCents: 8000 },
    ],
  },
  {
    name: 'Mariana Costa Souza',
    email: 'mariana.professora@demo.servicofeito.local',
    profession: 'Professora de matemática',
    headline: 'Reforço escolar e preparação para o ENEM',
    bio: 'Licenciada em Matemática, com 8 anos de experiência em aulas particulares.',
    city: 'São Paulo',
    neighborhood: 'Vila Mariana',
    categories: ['Professor particular'],
    status: ProfessionalStatus.APPROVED,
    services: [
      { category: 'Professor particular', title: 'Aula particular de matemática (1h)', description: 'Presencial ou online, ensino fundamental, médio e ENEM.', priceType: PriceType.HOURLY, priceCents: 9000 },
    ],
  },
  {
    name: 'Roberto Nunes Pereira',
    email: 'roberto.pintor@demo.servicofeito.local',
    profession: 'Pintor',
    headline: 'Pintura residencial e texturas',
    bio: 'Cadastro novo aguardando aprovação (exemplo para testar o painel).',
    city: 'Fortaleza',
    neighborhood: 'Messejana',
    categories: ['Pintor'],
    status: ProfessionalStatus.PENDING_APPROVAL,
    services: [
      { category: 'Pintor', title: 'Pintura de cômodo', description: 'Pintura de paredes e teto (tinta à parte).', priceType: PriceType.ON_QUOTE },
    ],
  },
  {
    name: 'Fábio Teixeira Gomes',
    email: 'fabio.montador@demo.servicofeito.local',
    profession: 'Montador de móveis',
    headline: 'Montagem rápida e cuidadosa',
    bio: 'Conta suspensa (exemplo para testar o painel e a regra de não aparecer nas buscas).',
    city: 'São Paulo',
    neighborhood: 'Pinheiros',
    categories: ['Montador de móveis'],
    status: ProfessionalStatus.SUSPENDED,
    services: [
      { category: 'Montador de móveis', title: 'Montagem de guarda-roupa', description: 'Montagem de guarda-roupas de 2 a 6 portas.', priceType: PriceType.FIXED, priceCents: 15000 },
    ],
  },
];

const DEMO_CUSTOMERS = [
  { name: 'Luciana Martins', email: 'luciana.cliente@demo.servicofeito.local', city: 'Fortaleza', neighborhood: 'Aldeota' },
  { name: 'Pedro Henrique Santos', email: 'pedro.cliente@demo.servicofeito.local', city: 'São Paulo', neighborhood: 'Moema' },
];

const DEMO_PASSWORD = 'Teste1234';

async function main() {
  console.log('→ Estados');
  for (const [uf, name] of STATES) {
    await prisma.state.upsert({ where: { uf }, update: { name }, create: { uf, name } });
  }
  const states = new Map((await prisma.state.findMany()).map((s) => [s.uf, s.id]));

  console.log('→ Cidades');
  for (const [name, uf, ibgeCode] of CITIES) {
    await prisma.city.upsert({
      where: { ibgeCode },
      update: {},
      create: { name, slug: slugify(name), ibgeCode, stateId: states.get(uf)!, source: CitySource.SEED },
    });
  }
  const cities = new Map((await prisma.city.findMany()).map((c) => [c.name, c.id]));

  console.log('→ Categorias');
  for (const [index, [name, description, icon]] of CATEGORIES.entries()) {
    await prisma.category.upsert({
      where: { slug: slugify(name) },
      update: { description, icon, sortOrder: index },
      create: { name, slug: slugify(name), description, icon, sortOrder: index },
    });
  }
  const categories = new Map((await prisma.category.findMany()).map((c) => [c.name, c.id]));

  console.log('→ Super administrador');
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@servicofeito.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345';
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    await prisma.user.create({
      data: {
        role: UserRole.ADMIN,
        name: process.env.SEED_ADMIN_NAME ?? 'Administrador Geral',
        email: adminEmail,
        passwordHash: await argon2.hash(adminPassword, { type: argon2.argon2id }),
        administrator: { create: { level: AdminLevel.SUPER_ADMIN } },
      },
    });
    console.log(`  criado: ${adminEmail}`);
  } else {
    console.log(`  já existe: ${adminEmail} (senha não alterada)`);
  }

  if ((process.env.SEED_DEMO_DATA ?? 'true') !== 'true') {
    console.log('SEED_DEMO_DATA=false — dados de demonstração não criados.');
    return;
  }

  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  console.log('→ Profissionais de demonstração');
  for (const [i, p] of DEMO_PROFESSIONALS.entries()) {
    if (await prisma.user.findUnique({ where: { email: p.email } })) continue;
    const cpf = generateCpf(1000 + i);
    const cityId = cities.get(p.city)!;
    const now = new Date();
    await prisma.user.create({
      data: {
        role: UserRole.PROFESSIONAL,
        name: p.name,
        email: p.email,
        phone: `8599${String(1000000 + i).slice(-7)}`,
        whatsapp: `8599${String(1000000 + i).slice(-7)}`,
        passwordHash,
        cpfEncrypted: encryptValue(cpf, ENC_KEY),
        cpfHash: hmacValue(cpf, HASH_KEY),
        birthDate: new Date('1988-05-10T00:00:00.000Z'),
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        addresses: {
          create: [
            {
              type: AddressType.BUSINESS,
              cep: '60000000',
              street: 'Rua de Demonstração',
              number: String(100 + i),
              neighborhood: p.neighborhood,
              cityId,
              isDefault: true,
            },
          ],
        },
        professional: {
          create: {
            slug: `${slugify(p.name)}-demo${i}`,
            profession: p.profession,
            headline: p.headline,
            bio: p.bio,
            status: p.status,
            statusReason: p.status === ProfessionalStatus.SUSPENDED ? 'Exemplo de suspensão para testes.' : null,
            approvedAt: p.status === ProfessionalStatus.APPROVED ? now : null,
            statusChangedAt: now,
            baseCityId: cityId,
            categories: { create: p.categories.map((name) => ({ categoryId: categories.get(name)! })) },
            serviceAreas: { create: [{ cityId }, { cityId, neighborhood: p.neighborhood }] },
            availability: {
              create: [1, 2, 3, 4, 5].flatMap((weekday) => [
                { weekday, startTime: '08:00', endTime: '12:00' },
                { weekday, startTime: '13:00', endTime: '18:00' },
              ]),
            },
            services: {
              create: p.services.map((s) => ({
                categoryId: categories.get(s.category)!,
                title: s.title,
                description: s.description,
                priceType: s.priceType,
                priceCents: s.priceCents ?? null,
              })),
            },
          },
        },
      },
    });
    console.log(`  ${p.name} (${p.status})`);
  }

  // Menor preço de cada profissional (ordenação da busca)
  await prisma.$executeRaw`
    UPDATE professionals p SET "minPriceCents" = (
      SELECT MIN(s."priceCents") FROM professional_services s
      WHERE s."professionalId" = p.id AND s."isActive" AND s."deletedAt" IS NULL
    )`;

  console.log('→ Clientes de demonstração');
  for (const c of DEMO_CUSTOMERS) {
    if (await prisma.user.findUnique({ where: { email: c.email } })) continue;
    const now = new Date();
    await prisma.user.create({
      data: {
        role: UserRole.CUSTOMER,
        name: c.name,
        email: c.email,
        phone: '85988887777',
        passwordHash,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        customer: { create: {} },
        addresses: {
          create: [
            {
              type: AddressType.RESIDENTIAL,
              label: 'Casa',
              cep: '60000000',
              street: 'Avenida Exemplo',
              number: '500',
              neighborhood: c.neighborhood,
              cityId: cities.get(c.city)!,
              isDefault: true,
            },
          ],
        },
      },
    });
    console.log(`  ${c.name}`);
  }

  console.log(`\nPronto! Senha de todos os usuários de demonstração: ${DEMO_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
