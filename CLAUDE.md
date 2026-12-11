# Materiais Usadosbr

Canal de vídeos tutoriais da Usadosbr, no estilo YouTube. Publicado no GitHub Pages; depois também no Netlify, ligado ao mesmo repositório.
Dono: Daniel (Usadosbr). Textos da página em português do Brasil.

## Como trabalhar
- Faça só o que o Daniel pedir. Ao terminar, resuma o que mudou, faça commit com mensagem clara e push na main.
- Antes de apagar arquivos ou mudar a estrutura, confirme com ele.
- Nunca coloque na página dados pessoais reais, senhas, tokens ou links privados.

## Tecnologia
- HTML, CSS e JavaScript puros, sem build e sem dependências. A página tem que abrir direto no GitHub Pages.
- Arquivos: index.html (página), config.js (URL do cofre e Client ID do Google), assets/ (logo-usadosbr.png e icone-u.png),
  apps_script/Codigo.gs (cofre), PUBLICAR_LOGIN.md (passo a passo de publicação).
- apps_script/Dados_iniciais.gs tem os links do Drive e fica fora do git (.gitignore). Nunca commitar links do Drive.
- No dia a dia, vídeos e e-mails autorizados são editados na planilha "Materiais Usadosbr - Cadastro", não no código.

## Link aberto + login da equipe
- Link aberto: sem login, a página pede ao Apps Script (acao "publicos") os vídeos que não são internos.
  Qualquer pessoa com o link vê esses vídeos. No topo fica o botão "Entrar · equipe".
- Se o cofre não responder à acao "publicos" (versão antiga implantada), a página volta a exigir login.
- Login: depois do "Entrar com Google", a página manda o token ao Apps Script (cofre),
  que confere o e-mail e devolve só a lista que a pessoa pode ver. Mesmo modelo do CRM Credicarro.
- Contas @usadosbr.com entram sempre e veem tudo. Outras contas só entram se estiverem na aba Autorizados
  e nunca recebem vídeos internos.
- Apps Script implantado como "Executar como: Eu" e "Qualquer pessoa". Propriedade do script: CLIENT_ID.
- Quem não tem conta Google entra com código por e-mail (só e-mails da aba Autorizados). Código: 6 dígitos, 10 min,
  5 tentativas, 3 pedidos a cada 15 min. Sessão assinada (s1.…) de 12 h. Entrada por código nunca vê vídeo interno.

## Visual
- Cores: azul-marinho #0B2D4E, verde #19C267, lima #A9E34B.
- Fontes: Poppins (títulos) e Nunito Sans (texto), do Google Fonts.
- O logo tem texto branco: usar só sobre fundo escuro.
- Responsivo (celular primeiro), com modo escuro e foco visível no teclado.
- Nada de emoji no site. Ícones e ilustrações sempre desenhados em SVG, no estilo de traço dos ícones existentes.

## Layout
- Barra do topo azul-marinho com o logo e a busca.
- Início: o Iago (assets/iago.png, mascote da empresa) e dois botões grandes de trilha:
  "Tudo em 1 · Lojas e Concessionárias" (verde, #lojas) e "Tudo em 1 · EGV" (azul, #egv). Não existe mais "Todos".
- Página da trilha: grade de miniaturas 16:9, com a duração no canto, o título e o canal "Usadosbr".
- Contorno das miniaturas: EGV azul #2F80ED, Lojas verde #19C267, as duas em degradê, uso interno laranja #FFB020.
- A busca procura em todas as trilhas.
- Dentro da trilha, para contas @usadosbr.com: seções "Para todos" e "Interno · Usadosbr" e o seletor Tudo / Para todos / Interno.
  Quem é de fora vê uma lista só, sem seções nem seletor. A ordem dos vídeos é a ordem das linhas da aba Videos.
- Ao clicar: tela de assistir com o player grande, título, descrição, "Neste vídeo" (passos numerados), botão "Copiar link do vídeo" e a coluna "Mais vídeos".
- Cada vídeo tem link próprio por hash (ex.: #relatorio-pre-aprovados).

## Apresentações
- Ficam em assets/apresentacoes/<id>/01.jpg, 02.jpg... (slides exportados do PowerPoint em 1920x1080, JPG 85).
- Cadastro no index.html: objeto APRESENTACOES (titulo, cat, slides, descricao, pontos).
- Aparecem como material igual aos vídeos (card com a capa = slide 1 e "N slides"), sempre no começo da trilha,
  e também na busca. Abrem pelo card ou pelo link #apresentacao-<id>: tela cheia, setas, deslizar no celular, Esc fecha.
- Trilha EGV é "em ordem" (ordem: true em TRILHAS): seção "Comece por aqui", uma lista só com os materiais numerados
  (apresentação primeiro, depois os vídeos na ordem da aba Videos), sem separar Para todos / Interno.
- Embaixo de cada slide aparecem os principais pontos (campo pontos: [título, [itens]] por slide). Em tela cheia, só o slide.
- São abertas para todos (o repositório é público). Atual: egv (EGV Auto Service, 8 slides, com preços).

## Perguntas frequentes
- Objeto FAQ no index.html, por trilha: [pergunta, resposta]. Aparece no fim da página da trilha, em perguntas que abrem e fecham.
- Na resposta, links no formato [texto](#id-do-video) ou [texto](https://...). Atual: EGV (11 perguntas, baseadas na apresentação) e Lojas (7 perguntas).

## Vídeos (Google Drive)
- Cada vídeo fica no Drive com compartilhamento "Qualquer pessoa com o link" (Leitor).
- Na planilha o Daniel cola o link inteiro; a página extrai o ID.
- Vídeos internos ficam no Drive compartilhados só com a organização Usadosbr.
- Player: https://drive.google.com/file/d/ID/preview
- Miniatura: https://drive.google.com/thumbnail?id=ID&sz=w640. Se falhar, usar uma capa azul-marinho com o título.
- Sem link cadastrado: mostrar o aviso "Link do Drive ainda não cadastrado".

## Colunas da aba Videos
id, titulo, descricao, categoria (egv, lojas ou "egv, lojas"), duracao, drive, passos (um por linha na célula), interno (SIM ou vazio)

## Vídeos atuais
1. Como subir a base de clientes no CRM | egv | 1:37
2. Como subir a base no Simulador de pré-aprovação | lojas | 1:37
3. Como extrair o relatório de pré-aprovados | egv e lojas | 1:10
4. EGV Auto Service: cadastrando corretoras | egv | 2:28 | interno
5. Como chamar o cliente no WhatsApp | egv e lojas | 0:40
6. Tarefas, agenda e anotações | egv e lojas | 0:46
7. Como mover o lead e ler o Dashboard | egv e lojas | 0:49

## Conferência de vídeo novo (obrigatória antes de publicar)
- Antes de liberar um vídeo novo, conferir os quadros dele à procura de telas internas:
  principalmente a tela CONTAS (ADM interno da UBR), dados reais de clientes, CPFs, e-mails, valores.
- Ferramenta: ferramentas/conferir-video.html (mostra um quadro a cada N segundos). Precisa do .mp4 no computador.
- Achou tela interna: avisar o Daniel e não publicar como aberto. Ele decide entre regravar, cortar ou marcar como interno.
- Interno (coluna interno = SIM) é só para contas @usadosbr.com, e o arquivo fica na pasta "Materiais Usadosbr - Interno" do Drive.
  Vídeo aberto para todos fica na pasta "Materiais CRM".

## Atenção
- O vídeo 4 é de uso interno: só contas @usadosbr.com recebem. Mostrar a etiqueta "Uso interno" e o alerta "Não envie às corretoras".
- O repositório é público (GitHub Pages grátis). Nada de links do Drive, e-mails de autorizados ou dados da planilha no git.
