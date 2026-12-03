# Inventário Mediterrâneo

Sistema de controle de estoque do almoxarifado do Colégio Mediterrâneo (Salvador, BA).
Funciona no navegador e pode ser **instalado como aplicativo** no Windows, Mac, Linux, Android e iPhone.

**Endereço:** https://juancerqueiramiranda.github.io/inventorymediterraneo/

## O que ele faz

- **Produtos** com código, categoria, grupo, unidade, local, estoque mínimo e observações
- **Entradas e saídas** com observação (de onde veio, para onde foi), com bloqueio de saída maior que o estoque
- **Contagem de estoque** para corrigir a quantidade depois de um inventário físico
- **Histórico imutável**: toda mudança de quantidade gera um registro que ninguém consegue editar nem apagar
- **Painel** com totais, produtos abaixo do mínimo e últimas movimentações
- **Exportação para planilha** (CSV, abre no Excel)
- **Contas com confirmação de e-mail**, recuperação de senha por e-mail e troca de senha
- **Níveis de acesso** com aprovação de cada pessoa pelo administrador
- **Auditoria** de exclusões, renomeações e mudanças de acesso
- Atualiza em tempo real em todos os computadores abertos

## Níveis de acesso

| Nível | Pode |
|---|---|
| **Administrador** | Tudo. Libera contas novas, muda níveis, desativa pessoas e vê a auditoria |
| **Gestor** | Produtos, categorias e grupos, contagem de estoque e exclusões |
| **Operador** | Cadastra e edita produtos, registra entradas e saídas |
| **Consulta** | Só visualiza o estoque e o histórico |
| **Aguardando liberação** | Conta nova: não vê nada até um administrador escolher o nível |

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
3. Aba **Configurações** → **Domínios autorizados** → **Adicionar domínio** → `juancerqueiramiranda.github.io`.
4. Ainda em **Configurações** → **Política de senha**: exigir no mínimo 8 caracteres, letra minúscula e número (recomendado).
5. Confira que **Proteção contra enumeração de e-mails** está ativada (vem ativada em projetos novos).
6. Aba **Modelos** → clique no lápis → **Idioma do modelo**: Português (Brasil). Assim os e-mails de confirmação e de nova senha chegam em português.

### 3. Criar o banco de dados
1. Menu **Criação** → **Firestore Database** → **Criar banco de dados**.
2. Local: `southamerica-east1 (São Paulo)` → **Iniciar no modo de produção** → **Criar**.
3. Aba **Regras** → apague tudo → cole **todo** o conteúdo do arquivo [`firestore.rules`](firestore.rules) → **Publicar**.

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
1. Abra o site → **Criar conta** com `juancerqueiramiranda@gmail.com`.
2. Clique no link do e-mail de confirmação (olhe o spam). A tela continua sozinha.
3. Você entra como **Administrador**. Crie as categorias e os grupos e cadastre os produtos.
4. Peça para a equipe criar as contas e libere cada pessoa em **Usuários**.

---

## Instalar como aplicativo

No **Chrome** ou no **Edge**: abra o site e clique em **Instalar aplicativo** (na barra lateral ou na tela de login) ou no ícone de instalar no fim da barra de endereço. Ele ganha ícone no menu Iniciar e na área de trabalho e abre em janela própria. **Não precisa de permissão de administrador do Windows.**

No celular: Android (Chrome) → menu ⋮ → **Instalar app**. iPhone (Safari) → Compartilhar → **Adicionar à Tela de Início**.

As atualizações publicadas no GitHub chegam sozinhas no aplicativo instalado.

## Logo

`assets/logo.svg` e os ícones em `assets/` são um monograma provisório nas cores do sistema. Para usar o logo oficial do colégio, substitua `assets/logo.svg` (e, se quiser, os PNGs `icon-192.png`, `icon-512.png` e `icon-maskable-512.png`, quadrados) mantendo os mesmos nomes. As cores ficam no começo de `css/app.css`.

## Segurança

Veja [SEGURANCA.md](SEGURANCA.md).

## Estrutura

```
index.html            todas as telas
css/app.css           visual
js/app.js             lógica (login, níveis, estoque)
js/ui.js              utilidades de tela (sem innerHTML com dados)
js/config.js          chaves do Firebase e administradores
firestore.rules       regras de segurança do banco (a parte que manda de verdade)
manifest.webmanifest  dados do aplicativo instalável
sw.js                 service worker (abre rápido e permite instalar)
```
