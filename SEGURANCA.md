# Segurança do Inventário Mediterrâneo

## Como a proteção funciona

O site é público (qualquer pessoa pode ver o código no GitHub), então **nada de segurança depende do JavaScript da página**. Quem decide o que cada pessoa pode ler ou gravar são as **regras do Firestore** (`firestore.rules`), que rodam nos servidores do Google. Mesmo que alguém altere a página no próprio navegador, o servidor recusa o que a regra não permite.

## O que está protegido

### Contas e senhas
- Cada `nome.cmed` é único, garantido pelo servidor, e não pode ser trocado depois de criado.
- Login com Google por janela (popup); a CSP libera só os domínios do Google necessários para isso.
- Senhas guardadas e verificadas pelo Firebase Authentication (nunca passam pelo nosso código nem ficam no navegador).
- **E-mail confirmado é obrigatório**: sem clicar no link, a conta não lê nem grava nada.
- Contas novas nascem como **Aguardando liberação** e só um administrador escolhe o nível.
- Recuperação de senha mostra a mesma mensagem com ou sem conta cadastrada (não revela quem usa o sistema).
- Senha com pelo menos 8 caracteres, com letras e números (reforce em Authentication → Política de senha).
- Troca de senha exige a senha atual.
- O Firebase bloqueia sozinho muitas tentativas de login seguidas.
- **Saída automática após 30 minutos sem uso** (computadores compartilhados). "Manter conectado" vem desmarcado: sem ele, a sessão termina ao fechar o navegador.

### Níveis de acesso (verificados no servidor)
- Cada operação confere o nível da pessoa no banco: Consulta (1), Operador (2), Gestor (3), Administrador (4).
- Ninguém consegue se promover: a pessoa só pode mudar o próprio nome.
- Conta desativada perde o acesso na hora, mesmo com a página aberta.
- O dia a dia é desativar, não apagar. Quando precisa, o admin pode **resetar o perfil** (apaga o perfil, mas guarda nome, usuário e setor para a pessoa só confirmar no próximo login, voltando como Pendente) ou **excluir a conta** (apaga o perfil e solta o nome.cmed, sem guardar nada). Os dois pedem que se digite RESETAR ou EXCLUIR, nunca valem para a própria conta, para o admin principal nem para o Dev, e quem está no setor Desenvolvedor só o Dev mexe.
- Movimentações, empréstimos e o Histórico continuam apontando para quem fez, mesmo depois de um reset ou exclusão.
- Trocar e-mail (Minha conta): a pessoa confirma que é ela (senha atual, ou a conta Google) e o Firebase manda um link para o e-mail novo; a troca só vale depois do clique. O e-mail antigo recebe um aviso com link para desfazer. O perfil e o nome.cmed só passam a apontar para o e-mail que já está confirmado no login (as regras conferem pelo token). O admin principal e o Dev também podem trocar, mas recebem um aviso: o acesso deles vem do e-mail, então o novo precisa entrar em ADMIN_EMAILS/DEV_EMAILS (config.js e firestore.rules) antes da confirmação.
- Chamados: cada pessoa vê só os seus. Quem atende (lê todos, responde e resolve) são o Dev, os administradores e quem está no setor Tecnologia (TI) com acesso já liberado. Ninguém entra nem sai da TI sozinho: só um admin muda esse setor, porque ele dá acesso aos chamados de todo mundo. Quem escolhe TI no cadastro nasce Pendente, então o admin vê o setor antes de liberar.

### Nível Dev
- Definido pelo e-mail nas regras do servidor (`devEmails()`), não por um campo que alguém possa editar. Não aparece na lista de níveis e ninguém consegue atribuí-lo.
- O modo manutenção é aplicado no servidor: com ele ligado, as regras tratam todo mundo (menos o Dev) como sem acesso.
- A configuração geral (`config/app`) é pública só para leitura (aviso e manutenção aparecem no login); só o Dev grava.
- O registro de erros aceita gravação de qualquer pessoa logada, com campos e tamanhos validados; só o Dev lê e apaga.

### Integridade dos dados
- Todo campo é validado no servidor: tipo, tamanho máximo e só os campos esperados.
- Quantidades são números inteiros, nunca negativos.
- **Nenhuma quantidade muda sem histórico**: a regra exige que cada mudança de estoque venha junto com um registro novo de movimentação, e confere que antes/depois batem com a conta.
- Saída maior que o estoque é recusada.
- Movimentações e Histórico **não podem ser editadas nem apagadas** por ninguém, nem pelo administrador.
- Data e hora vêm do servidor, não do computador da pessoa.
- Qualquer coleção que não esteja nas regras fica bloqueada.

### Página
- Todo texto digitado é exibido como texto puro (sem `innerHTML`), o que impede injeção de código (XSS). Testado com `<img src=x onerror=alert(1)>` como nome de produto.
- **Content Security Policy**: a página só executa scripts dela mesma e do Firebase; bloqueia plugins, scripts embutidos e envio de formulários para fora.
- Não abre dentro de outros sites (proteção contra clickjacking).
- Exportação CSV neutraliza fórmulas (`=`, `+`, `-`, `@`) para não executar nada ao abrir no Excel.
- O aplicativo instalado guarda só os arquivos do site, nunca os dados do estoque.

## Limites conhecidos

- **GitHub Pages não permite cabeçalhos HTTP próprios.** A CSP vai por `<meta>`, que cobre quase tudo, mas `frame-ancestors` só funciona por cabeçalho; por isso a proteção contra abrir em outro site é feita por script. Se um dia hospedar no Firebase Hosting, dá para adicionar os cabeçalhos completos.
- **A chave `apiKey` é pública**, como em todo app Firebase. Restrinja-a ao domínio do site (README, passo 5).
- **O e-mail do administrador aparece no código público** (`js/config.js` e `firestore.rules`). Isso não dá acesso a ninguém: para entrar como ele, é preciso confirmar o e-mail na caixa de entrada dele. Se preferir não expor, use um e-mail só para o sistema.
- **Usuário `nome.cmed` revela o e-mail para quem souber o usuário.** O login precisa converter o usuário no e-mail antes de entrar, então a ficha de cada `nome.cmed` é legível sem login (listar todos é proibido). Não dá acesso a nada, mas quem adivinhar um usuário descobre o e-mail da pessoa.
- **App Check** (prova de que o acesso vem do site oficial) não está ligado. É opcional e pode ser ativado depois no console do Firebase.

## Checklist depois de configurar

- [ ] Regras de `firestore.rules` publicadas no Firestore
- [ ] Provedor Google ativado em Authentication → Método de login
- [ ] Domínio `juancerqueiramiranda.github.io` em Authentication → Domínios autorizados
- [ ] Política de senha configurada
- [ ] Proteção contra enumeração de e-mails ativada
- [ ] Chave da API restrita ao site
- [ ] Testado: conta nova fica aguardando e não vê nada antes da liberação
