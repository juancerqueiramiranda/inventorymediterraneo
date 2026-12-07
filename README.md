# Inventário Mediterrâneo

Sistema de controle de estoque do almoxarifado do Colégio Mediterrâneo (Salvador, BA).
Funciona no navegador (computador e celular) e pode ser **instalado como programa** no Windows, Mac e Linux.

**Endereço:** https://juancerqueiramiranda.github.io/inventorymediterraneo/

## O que ele faz

- **Produtos** com código, grupo (tipo: Papelaria, Limpeza…), setor (a quem pertence: Secretaria, Laboratório…), local onde fica guardado, unidade, estoque mínimo e observações
- **Entradas e saídas** com observação (de onde veio, para onde foi), com bloqueio de saída maior que o estoque
- **Atalhos na busca de produtos**: Faltando, Estoque baixo, Estoque em dia e Vencendo, cada um mostrando quantos produtos tem
- **Validade** opcional em cada produto (fabricado em / válido até), com aviso 30 dias antes de vencer no Painel e na lista
- **Empréstimos** (projetor, caixa de som, notebook…): o item sai do estoque, fica registrado com quem está e até quando, aparece como atrasado depois da data e volta para o estoque ao marcar "devolvido"
- **Relatório do mês** (gestor para cima): o que mais saiu e entrou, saídas por setor e por grupo e diferenças encontradas nas contagens, com exportação
- **Contagem de estoque** para corrigir a quantidade depois de um inventário físico
- **Histórico imutável**: toda mudança de quantidade gera um registro que ninguém consegue editar nem apagar
- **Painel** com totais, produtos abaixo do mínimo, últimas movimentações, validade e empréstimos atrasados
- **Exportação para planilha** (CSV, abre no Excel)
- **Login pelo usuário no padrão `nome.cmed`** ou com a conta Google
- **Contas com confirmação de e-mail**, recuperação de senha (pelo usuário ou e-mail) e troca de senha
- **Níveis de acesso** com aprovação de cada pessoa pelo administrador
- **Histórico** de exclusões, renomeações e mudanças de acesso, com busca por data (Movimentações também)
- **Tema claro e escuro** (ou automático, seguindo o aparelho)
- Atualiza em tempo real em todos os computadores abertos

## Níveis de acesso

| Nível | Pode |
|---|---|
| **Desenvolvedor** | Só o e-mail em `DEV_EMAILS` (js/config.js) e `devEmails()` (firestore.rules). Tudo do administrador e o menu **Dev** |
| **Administrador** | Tudo. Libera contas novas, muda níveis e setores, desativa, reseta ou exclui contas, vê o Histórico e atende os Chamados |
| **Gestor** | Produtos, grupos e setores, contagem de estoque e exclusões |
| **Operador** | Cadastra e edita produtos, registra entradas e saídas |
| **Consulta** | Só visualiza o estoque e o histórico |
| **Aguardando liberação** | Conta nova: não vê nada até um administrador escolher o nível |

Todo mundo tem um usuário no padrão **`nome.cmed`** (2 a 20 letras minúsculas ou números antes do ponto, sem repetir). É ele que se digita para entrar; quem digitar só `juan` entra como `juan.cmed`. O e-mail serve para confirmar a identidade e recuperar a senha. Todo cadastro, inclusive pelo Google, exige nome completo, `nome.cmed` e setor; quem entra com Google preenche isso no primeiro acesso e também cria uma senha, para poder entrar com `nome.cmed` e senha; o servidor recusa perfis incompletos.

Quem cria conta confirma o e-mail e fica aguardando. O administrador vê um aviso em **Usuários** e escolhe o nível da pessoa; a tela dela libera sozinha.

O e-mail `juancerqueiramiranda@gmail.com` entra sempre como Administrador. Para trocar ou adicionar administradores fixos, edite a lista nos **dois** arquivos: `js/config.js` (`ADMIN_EMAILS`) e `firestore.rules` (`adminEmails()`).

---

## Configuração (uma vez só, uns 10 minutos)

O site usa o **Firebase** (do Google, plano gratuito) para as contas, os e-mails de confirmação e o banco de dados. Tudo é feito pelo navegador; não precisa instalar nada.

### 1. Criar o projeto
1. Entre em https://console.firebase.google.com com sua conta Google.
2. **Adicionar projeto** → nome `inventario-mediterraneo` → pode desativar o Google Analytics → **Criar projeto**.

### 2. Ativar login por e-mail e senha
1. Menu **Criação** → **Authentication** → **Vamos começar**.
2. Aba **Método de login** → **E-mail/senha** → ative só a primeira chave → **Salvar**.
3. Ainda em **Método de login** → **Adicionar novo provedor** → **Google** → **Ativar** → escolha o **e-mail de suporte do projeto** → **Salvar**.
4. Aba **Configurações** → **Domínios autorizados** → **Adicionar domínio** → `juancerqueiramiranda.github.io`.
5. Ainda em **Configurações** → **Política de senha**: exigir no mínimo 8 caracteres, letra minúscula e número (recomendado).
6. Confira que **Proteção contra enumeração de e-mails** está ativada (vem ativada em projetos novos).
7. Aba **Modelos** → clique no lápis → **Idioma do modelo**: Português (Brasil). Assim os e-mails de confirmação e de nova senha chegam em português.

### 3. Criar o banco de dados
1. Menu **Criação** → **Firestore Database** → **Criar banco de dados**.
2. Local: `southamerica-east1 (São Paulo)` → **Iniciar no modo de produção** → **Criar**.
3. Aba **Regras** → apague tudo → cole **todo** o conteúdo do arquivo [`firestore.rules`](firestore.rules) → **Publicar**.
   Sempre que `firestore.rules` mudar no GitHub, cole e publique de novo.

### 3b. (Opcional) Publicar as regras automaticamente pelo GitHub

O arquivo `.github/workflows/firebase.yml` cria o banco (se faltar) e publica `firestore.rules` sozinho sempre que ele muda. Para funcionar, ele precisa de uma chave, criada uma única vez:

1. Abra https://console.cloud.google.com/iam-admin/serviceaccounts?project=inventory-mediterraneo
2. **Criar conta de serviço** → nome `github-deploy` → **Criar e continuar**.
3. Em **Papel**, escolha **Administrador do Firebase** → **Continuar** → **Concluir**.
4. Clique na conta criada → aba **Chaves** → **Adicionar chave** → **Criar nova chave** → **JSON** → **Criar**. Um arquivo `.json` é baixado.
5. No GitHub: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   Nome: `FIREBASE_SERVICE_ACCOUNT`. Valor: abra o `.json` no Bloco de Notas, copie **tudo** e cole. **Add secret**.
6. **Apague o arquivo `.json` do computador.** Ele dá acesso total ao projeto: nunca envie por chat nem suba no GitHub.
7. Aba **Actions** do repositório → **Firebase** → **Run workflow**. Em 1 ou 2 minutos fica verde.

### 4. Ligar o site ao projeto
1. Ícone de engrenagem → **Configurações do projeto** → em **Seus apps**, clique no ícone **`</>`** (Web).
2. Apelido: `Inventário` → **não** marque Firebase Hosting → **Registrar app**.
3. Vai aparecer um bloco `const firebaseConfig = { ... }`. Copie os valores.
4. No GitHub, abra [`js/config.js`](js/config.js) → lápis (editar) → substitua os valores de exemplo pelos seus → **Commit changes**.
5. Em 1 ou 2 minutos o GitHub Pages publica a versão nova.

### 5. Proteger a chave (recomendado)
A `apiKey` do Firebase é pública por natureza; quem protege os dados são as regras. Mesmo assim, vale limitar onde ela funciona:
1. https://console.cloud.google.com/apis/credentials (mesmo projeto).
2. Clique na chave **Browser key (auto created by Firebase)**.
3. **Restrições do aplicativo** → **Sites** → adicione `https://juancerqueiramiranda.github.io/*` → **Salvar**.

### 6. Primeiro acesso
1. Abra o site → **Entrar com Google** usando `juancerqueiramiranda@gmail.com` e escolha seu `nome.cmed`.
   Ou **Criar conta** com usuário, esse e-mail e senha, e clique no link de confirmação (olhe o spam). A tela continua sozinha.
3. Você entra como **Administrador**. Em **Grupos e setores**, use o botão de sugestões comuns de escola (ou crie os seus) e cadastre os produtos.
4. Peça para a equipe criar as contas e libere cada pessoa em **Usuários**.

---

## Se aparecer "Não foi possível abrir o inventário"

A tela mostra um código curto (o detalhe técnico fica no console do navegador, F12):

| Código | O que costuma ser |
|---|---|
| `PERM` | Regras do Firestore não publicadas ou desatualizadas: cole de novo `firestore.rules` e publique |
| `BANCO` | O banco Firestore ainda não foi criado no projeto |
| `REDE` / `TEMPO` | Sem internet, ou o banco não respondeu |
| `SDK` | O navegador não conseguiu baixar o Firebase (rede da escola bloqueando `gstatic.com`?) |

## Menu Dev (só o desenvolvedor)

- **Diagnóstico:** versão do sistema e do Firebase, ambiente (navegador, app ou programa), conexão e tempo de resposta do banco, dados da sessão, cache do app (com botão para limpar) e "Copiar diagnóstico".
- **Ver como:** mostra as telas como Administrador, Gestor, Operador ou Consulta veriam. É só visual; uma faixa roxa no topo leva de volta ao modo Dev.
- **Erros:** o sistema registra sozinho os erros de qualquer pessoa logada (permissão, conexão, e-mail, falhas inesperadas), com quem, quando, onde e em qual navegador. Só o Dev vê.
- **Avisos e manutenção:** aviso geral numa faixa no topo (inclusive no login); **modo manutenção**, que bloqueia todo mundo menos o Dev, também no servidor; e **"Atualizar todos agora"**, que faz quem estiver com o sistema aberto recarregar a versão nova em 10 segundos.
- **Backup e importação:** backup completo em JSON e importação de produtos por planilha CSV, com prévia, validação linha a linha e criação de grupos e setores.

## Programa para Windows (.exe)

No Windows, o botão **Baixar o App** baixa `Inventario-Mediterraneo-Setup.exe` (cerca de 1,5 MB).

- Na primeira vez, o Windows pode mostrar **"O Windows protegeu o computador"**: clique em **Mais informações** → **Executar assim mesmo**. Isso acontece porque o instalador não tem assinatura digital paga.
- A instalação é só para o usuário do Windows e **não pede permissão de administrador**.
- O programa abre o sistema publicado numa janela própria, então **as atualizações do site chegam sozinhas**, sem reinstalar.
- **Login com Google no programa:** o Google não permite login dentro de programas. Ao clicar em "Entrar com Google", o programa abre o navegador principal do computador (ou o Chrome), a pessoa entra lá e o programa recebe a aprovação sozinho. A resposta volta por um endereço local (`127.0.0.1`) que só o programa escuta, com um código aleatório de uso único.

O código do programa fica em `desktop/` (Tauri). O instalador é gerado num computador Windows do GitHub pelo workflow **Programa Windows** sempre que `desktop/` muda (ou em Actions → Programa Windows → Run workflow) e publicado em **Releases**.

## No celular

No celular (Android e iPhone) o sistema é para uso rápido pelo navegador: **não tem botão de baixar o app**. A tela foi pensada para o toque: barra de atalhos embaixo (Painel, Produtos, Movimentos e Menu), tabelas que viram cartões, janelas que sobem de baixo, campos que não dão zoom sozinho no iPhone e respeito ao entalhe e à barra de gestos.

- **Entrada e saída rápida**: tocar em Entrada ou Saída abre − / + direto no cartão do produto, sem janela ("Anotar detalhes" abre a janela completa)
- **Exportar planilha** fica dentro do Menu, para não ocupar o topo da tela
- **Vibração leve** ao confirmar: no Android sempre; no iPhone a partir do iOS 18

## Logo

`assets/logo.svg` e os ícones em `assets/` são uma caixa de estoque nas cores do sistema. Para usar o logo oficial do colégio, substitua `assets/logo.svg` (e, se quiser, os PNGs `icon-192.png`, `icon-512.png` e `icon-maskable-512.png`, quadrados) mantendo os mesmos nomes. As cores ficam no começo de `css/app.css`.

## Por que não tem `.env` nem `npm install`

O projeto é HTML e JavaScript puro, publicado direto pelo GitHub Pages, sem etapa de build. O Firebase entra pelo CDN oficial do Google (versão fixa 13.4.0) e a configuração fica em `js/config.js`. Os valores do `firebaseConfig` são públicos por natureza (qualquer site com Firebase os mostra no navegador); nenhuma chave de administrador ou de servidor fica no projeto.

## Segurança

Veja [SEGURANCA.md](SEGURANCA.md).

## Estrutura

```
index.html            todas as telas
css/app.css           visual
js/app.js             lógica (login, níveis, estoque)
js/ui.js              utilidades de tela (sem innerHTML com dados)
js/config.js          chaves do Firebase e administradores
js/firebase.js        inicialização única do Firebase (SDK oficial via CDN)
firestore.rules       regras de segurança do banco (a parte que manda de verdade)
desktop-login.html    página de login com Google usada pelo programa de Windows
desktop/              programa de Windows (Tauri)
manifest.webmanifest  dados do aplicativo instalável
sw.js                 service worker (abre rápido e permite instalar)
```
