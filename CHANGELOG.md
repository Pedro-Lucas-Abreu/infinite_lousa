# Mudanças

## Recorte de imagens e páginas de PDF

- Com **Selecionar**, clique numa foto ou página de PDF e arraste as alças laranja nas bordas. As alças azuis nos cantos continuam redimensionando. Em PDF travado, só o recorte é permitido. Arraste para fora ou use **Desfazer** para recuperar a área; os arquivos originais e as anotações não são alterados. **Editar → Recortar imagem** ainda permite ajustar uma foto pelo teclado.
- Em **Quadros → Excluir página**, remova só a página desejada de um PDF importado. O PDF original e as outras páginas não são alterados. As anotações continuam na lousa e **Desfazer** restaura a página.

## Editor de texto matemático e hiperlinks

- **T** abre o editor de texto e **Q** abre o mesmo editor com o cursor na fórmula. Digite `pi` + **Tab** para inserir **π** ou escolha pelo menu **Símbolos**. Misture texto com fórmulas entre `$...$` na linha ou `$$...$$` em uma linha própria e confira a prévia.
- Cole um endereço HTTP ou HTTPS no editor ou na lousa para criar um link. Use **Ctrl+K** para dar um nome ao link, editar seu endereço ou removê-lo. Abra com **Ctrl+clique**, ou com um clique no modo apresentação.
- As lousas antigas e as equações de Bhaskara abrem no novo editor. O PDF mantém a matemática em vetor e os links clicáveis. O PNG mantém a aparência.

## Correção dos instrumentos e sólidos geométricos

- Passe a Caneta ou o Marca-texto rapidamente de um lado ao outro da régua, dos esquadros ou do transferidor. O traço acompanha o contorno e a tinta fica fora do corpo. Segure **Alt** para desenhar através do instrumento. Se dois instrumentos sobrepostos impedirem a conexão, pode haver uma interrupção no traço. **Ctrl+Z** desfaz o gesto inteiro.
- Abra **Sólido** na barra ou use **Alt+Shift+G**. Escolha entre cubo, paralelepípedo, prismas, pirâmides, sólidos regulares, cilindro, cone, esfera e troncos. Use o duplo clique com **Seleção** para alterar a vista, as dimensões e o estilo.
- Teste a vista oblíqua, o preenchimento leve e as opções **Mostrar altura** e **Mostrar raio**. **Shift+Y** exporta o desenho completo em PDF, com as arestas ocultas tracejadas em vetor.

## C2b — Instrumentos de apoio

- **Instrumentos sólidos**, em **Ajustes** ou com **Alt+9**, faz a Caneta e o Marca-texto contornarem a régua, os esquadros e o transferidor. Segure **Alt** para desenhar através deles. O reconhecimento de formas continua disponível na borda.
- Com a **Caneta**, arraste do centro do transferidor para desenhar a semirreta. A leitura aparece junto ao cursor. Segure **Shift** para usar graus fracionários.
- O compasso mostra o raio em unidades da lousa. **Instrumentos → Travar raio** ou **Alt+R** reaproveita o último raio confirmado nos próximos gestos.

## C3 — Mais formas e ajustes de reconhecimento

- A pausa de **0,7 s** também reconhece losangos, trapézios, pentágonos e hexágonos. Pentágonos e hexágonos são regularizados quando todos os cantos se ajustam.
- Retângulos e quadrados quase alinhados endireitam. Os inclinados mantêm a rotação como polígonos de quatro vértices. Nos trapézios, as bases ficam paralelas.
- Laços arredondados podem virar círculos ou elipses. Letras pequenas, rabiscos, curvas abertas e contornos poligonais fora da lista permanecem como tinta quando o ajuste é incerto.

## C3 — Reconhecimento de formas

- Com a **Caneta**, desenhe e mantenha o botão esquerdo pressionado no fim do traço por cerca de **0,7 s**. Se o desenho encaixar, a prévia vira reta, círculo, elipse, retângulo, quadrado, triângulo ou seta.
- Solte o botão para confirmar a forma vetorial. **Ctrl+Z** restaura a tinta original. Traços pequenos ou sem ajuste claro permanecem como tinta.
- O botão **Reconhecer** e **Alt+8** ligam ou desligam o recurso. Ele começa ligado e lembra a escolha neste navegador.

## Nova lousa

- Use **Arquivo → Nova lousa**, **Nova** na barra ou **Alt+0**. Uma lousa com conteúdo pede confirmação. Você pode exportar PDF, salvar o arquivo `.board` ou apagar direto.
- A limpeza volta ao zoom de 100%, mantém as preferências e inicia um documento sem vínculo com o arquivo anterior. **Desfazer** restaura a lousa, a câmera e o vínculo por 30 segundos ou até a primeira edição.
- A exportação ou o salvamento precisam ser confirmados pelo navegador para iniciar a limpeza. Quando o navegador oferece só download, confira o arquivo antes de escolher **Apagar sem salvar**.

## Gráfico rápido, calculadora e Bhaskara

- Clique em **Gráfico** ou pressione **Z**. Digite `y = x^2 - 4` ou `x^2 - 4` e confirme com **Enter**. Se houver um plano selecionado, a função entra nele. O editor avisa quando a escala precisa de ajuste para exibir a curva.
- Abra a **Calculadora** com **F8**. Arraste o painel pelo cabeçalho, use o teclado ou os botões e copie o resultado. O painel fica visível na apresentação e guarda as 10 últimas operações da sessão.
- Abra **Bhaskara** com **Shift+F8**. Digite a equação ou os coeficientes. Consulte o discriminante, os passos e as raízes exatas e decimais. **Inserir na lousa** cria uma equação vetorial editável por linha.

## C2 — Instrumentos de geometria

- Abra **Instrumentos** para inserir régua, esquadro de 45°, esquadro de 30°–60° ou transferidor. Use **Seleção** para mover e arraste a alça superior para girar.
- Com **Caneta**, comece o gesto próximo à borda da régua ou do esquadro. O traço acompanha a borda em linha reta.
- No **Compasso**, arraste do centro até a borda para desenhar um círculo. Para um arco, faça um arraste para marcar o raio e outro para abrir o arco.
- Para mostrar os instrumentos no PDF, marque **Arquivo → Incluir instrumentos no PDF**. Círculos, arcos e linhas desenhados entram no PDF por padrão.

## C1 — Plano cartesiano e gráficos

- Pressione **F2** ou abra **Formas → Plano cartesiano** para inserir. Ajuste os limites, o passo, a cor, a espessura e a proporção 1:1. Com **Seleção**, dê duplo clique para editar.
- Adicione até 12 funções por plano, cada uma com sua cor. Experimente `2x+1`, `0,5x^2`, `sqrt(x)`, `1/x` e `tan(x)`. A prévia acompanha a edição.
- Mova, redimensione, copie ou apague o plano como os demais objetos. A grade, os eixos, a numeração e as curvas saem em vetor no PDF.

## Mais expansões LaTeX

- No editor, experimente `leq`, `deg`, `infty` ou `phi` seguidos de **Tab**. São 18 novas palavras para inserir símbolos e letras gregas.
- Em **Atalhos → Equações**, consulte **Palavra + Tab** e **Digite direto**. Cada entrada tem nome em português, símbolo ou prévia, forma de digitar e código LaTeX. Busque por `mais ou menos`, `±`, `pm` ou `menor ou igual`.

## Atalhos e edição de equações

- Abra o painel com **?** ou em **Arquivo → Atalhos**. Busque por tecla, ação ou categoria. **Esc** fecha o painel.
- No editor LaTeX, digite `^`, `_` ou `{` para abrir um par de chaves. Use **Tab** para avançar pelos campos ou digite `}` para passar pela chave já presente.
- Digite `frac`, `nroot` ou `alpha` e pressione **Tab** para expandir. Símbolos como `<=`, `->` e `inf` viram comandos LaTeX ao digitar. A lista completa fica em **Equações** no painel.

## Etapa B — Equações e apresentação

- **Q** abre o editor de equações com prévia ao digitar. **Enter** insere na cor ativa. Em **Seleção**, dê duplo clique na equação para alterar o LaTeX.
- Use a seleção para mover, redimensionar, copiar ou excluir equações. As fórmulas saem em vetor no PDF.
- **F** apresenta a lousa. Aproxime o mouse da borda superior para ver os controles. Use **K** para o laser e **S** para o spotlight.

## Etapa B — Texto e formas

- Pressione **T** e clique para digitar. Dê duplo clique em um texto com **Texto** ou **Seleção** para editar. **Enter** salva, **Shift+Enter** cria uma nova linha e **Esc** cancela.
- Em **Formas**, escolha linha, seta, retângulo, elipse ou polígono. Segure **Shift** para travar ângulos, desenhar um quadrado ou desenhar um círculo. No polígono, clique nos vértices e finalize com **Enter** ou duplo clique.
- Selecione texto e formas para mover, editar a posição, duplicar ou excluir. As formas saem como vetor no PDF.

## Correções após uso em aula

- Arrastar ou dar duplo clique na barra e nos menus deixa a interface livre de seleção. Os campos de entrada continuam com seleção normal, e **Ctrl+A** seleciona os objetos da lousa fora deles.
- O **botão direito arrasta a lousa** em qualquer ferramenta. O botão do meio fica inativo no canvas. **Ctrl**, **Espaço** e **Mão** continuam movendo a lousa.

## Etapa A — Lousa para aula

- Escreva com **P**, marque com **H** e apague traços inteiros com **E** ou segurando **X**. **Ctrl+Z** desfaz um gesto de apagar de uma vez.
- Arraste a barra até uma borda. Use **1–6** para favoritos, **V** para seleção retangular, **B** para laço e **G** para alternar o fundo.
- Cole um print com **Ctrl+V** ou arraste uma imagem. Arraste um PDF ou abra com **D**. Em **Quadros**, destrave uma página para mover junto com as anotações.
- Crie um quadro 16:9 com **N**, navegue pelas setas e enquadre com **Enter**. Use **Y** para PDF por quadros, **Shift+Y** para PDF de tudo e **J** para PNG do quadro atual.
