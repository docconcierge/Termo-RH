# Termo RH

Aplicação web para organizar a emissão e a assinatura de termos de responsabilidade por equipamentos. O fluxo conecta RH, TI e colaborador, gera o documento em PDF e envia as notificações por e-mail.

## Funcionalidades

- cadastro inicial do colaborador pelo RH;
- complementação dos equipamentos pelo TI;
- criação opcional da conta do colaborador no Zoho Mail;
- geração do termo em PDF com Puppeteer;
- assinatura eletrônica em uma página dedicada;
- envio do documento assinado ao RH e ao colaborador;
- painéis de itens pendentes, aguardando assinatura e concluídos;
- persistência local em SQLite, com migração dos antigos arquivos JSON.

## Fluxo da aplicação

1. O RH cadastra o colaborador e encaminha a solicitação ao TI.
2. O TI informa o e-mail e os equipamentos sob responsabilidade do colaborador.
3. A aplicação gera o rascunho e envia um link individual de assinatura, válido por sete dias.
4. O colaborador confere o documento e assina.
5. O PDF final é enviado por e-mail e o processo passa para a lista de concluídos.

## Requisitos

- Node.js 22 ou superior (o projeto usa `node:sqlite`);
- npm;
- Chromium/Chrome compatível com o Puppeteer, ou Docker.

## Configuração local

Clone o projeto, instale as dependências e crie a configuração local:

```bash
git clone https://github.com/docconcierge/Termo-RH.git
cd Termo-RH
npm ci
cp .env.example .env
```

No Windows PowerShell, use `Copy-Item .env.example .env` no último comando. Depois, edite o `.env` e substitua todos os valores de exemplo. O arquivo contém credenciais e está ignorado pelo Git.

Inicie em modo de desenvolvimento:

```bash
npm run dev
```

Ou execute como produção:

```bash
npm start
```

A aplicação estará disponível por padrão em `http://localhost:3000`.

## Variáveis de ambiente

| Variável | Obrigatória | Finalidade |
| --- | --- | --- |
| `PORT` | Não | Porta HTTP; padrão `3000`. |
| `SESSION_SECRET` | Sim | Chave longa e aleatória usada pela aplicação. |
| `RH_USERNAME` / `RH_PASSWORD` | Sim | Credenciais de acesso do RH. |
| `TI_USERNAME` / `TI_PASSWORD` | Sim | Credenciais de acesso do TI. |
| `EMPRESA_NOME` / `EMPRESA_CNPJ` | Sim | Identificação exibida no termo. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Sim | Conexão com o servidor SMTP. |
| `SMTP_USER` / `SMTP_PASS` | Sim | Autenticação do remetente. |
| `REMETENTE_NOME` | Não | Nome exibido nos e-mails. |
| `EMAIL_RH` / `EMAIL_TI` | Sim | Destinatários operacionais do fluxo. |
| `ZOHO_AUTO_CREATE_USER` | Não | Habilita a criação automática de contas no Zoho. |
| `ZOHO_*` | Condicional | Credenciais e preferências exigidas quando a automação Zoho está ativa. |

Consulte [`.env.example`](.env.example) para a lista completa e os formatos esperados.

## Docker

Preencha o `.env` e execute:

```bash
docker compose up --build -d
```

O diretório `data/` é montado como volume para preservar o banco entre recriações do contêiner. Para acompanhar a aplicação, use `docker compose logs -f`.

## Estrutura

```text
.
├── data/                 # Banco SQLite local (não versionado)
├── public/               # Páginas, estilos e scripts do navegador
├── templates/            # Modelo EJS usado na geração do termo
├── db.js                 # Persistência, migração e normalização de dados
├── server.js             # Rotas HTTP, PDF, e-mail e integração Zoho
├── Dockerfile
└── docker-compose.yml
```

## Canal de Ética e Escuta

- **Formulário público** (denúncia, sugestão e acompanhamento): porta `3002`, em servidor HTTP separado que só contém as rotas do canal.
- **Painel do RH**: `/rh/canal` na porta dos termos, com login próprio (`CANAL_USERNAME` / `CANAL_PASSWORD`). É este endereço que se cadastra no GLPI.
- **Dados**: `data/canal.db`, incluindo anexos e trilha de auditoria. Inclua no backup.

Publique na internet **somente a porta 3002**, atrás de HTTPS. As rotas atuais da porta dos termos (3001) não exigem login, por isso ela deve ficar restrita à rede interna.

Com proxy reverso, defina `TRUST_PROXY=1` e use no site do canal (nginx):

```nginx
access_log off;                                # não registrar IP de quem relata
client_max_body_size 11m;
proxy_set_header X-Forwarded-For $remote_addr; # ignora o valor enviado pelo cliente
proxy_set_header X-Forwarded-Proto $scheme;
```

## Segurança e dados

- Nunca faça commit do `.env`, do banco SQLite ou de arquivos da pasta `data/`.
- Use senhas exclusivas e uma `SESSION_SECRET` longa e aleatória.
- Restrinja a aplicação à rede e aos usuários autorizados, pois ela processa CPF, e-mail, assinatura e outros dados pessoais.
- Faça backup seguro do volume `data/` e defina uma política de retenção compatível com a LGPD.
- Em produção, publique a aplicação atrás de HTTPS e mantenha Node.js e dependências atualizados.

## Verificações antes de contribuir

```bash
npm run check
npm test
npm audit --omit=dev
```

Crie commits pequenos e descritivos e não inclua dados reais nos exemplos, testes ou capturas de tela.
# Central RH: formulários e comunicados

Na tela do RH, **Formulários** abre o gerenciador em uma nova aba. O acesso usa `RH_USERNAME` e `RH_PASSWORD` do `.env`; a senha precisa ter ao menos 12 caracteres. Se essas variáveis estiverem vazias ou a senha for curta, o gerenciador permanece fechado.

Importe os funcionários em CSV com cabeçalhos `nome,email` (separados por vírgula ou ponto e vírgula). A lista fica reutilizável em `data/formularios.db`. O RH pode criar formulários com resposta curta, resposta longa, escolha única, múltipla escolha, sim/não e nota de 1 a 5. Os links são individuais e aceitam uma resposta. Nos formulários identificados, a resposta é associada ao funcionário; nos anônimos, o sistema não associa o destinatário à resposta.

Os convites e os comunicados avulsos usam o SMTP já configurado em `SMTP_*`. Cada mensagem é enviada individualmente, sem expor os demais destinatários. O envio é feito em lotes de até 25 contatos. Os links são montados com o endereço pelo qual o RH abriu o gerenciador; confirme que os funcionários conseguem acessar esse endereço. Enquanto o sistema estiver somente em HTTP por IP, mantenha o acesso restrito à rede interna e não inclua dados sensíveis nos formulários.
# Documentos para assinatura no Central RH

Na aba **Documentos para assinar**, o RH pode redigir um termo ou anexar um contrato PDF de até 10 MB, escolher um funcionário da lista e enviar um link individual por e-mail. O funcionário lê o PDF, desenha a assinatura e confirma a concordância. O arquivo assinado preserva as páginas originais e acrescenta uma folha de registro com signatário, e-mail, horário e hash SHA-256 do PDF original. A cópia assinada é enviada ao RH e ao funcionário; o RH também pode baixá-la no gerenciador.
