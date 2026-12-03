# Infinite Lousa: uso em tablet e desempenho

**Base analisada:** [`ddfd73c`](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/commit/ddfd73cca417ba91e6242a2a6739353357224693), com recorte de fotos e exclusão de páginas de PDF. Revisão do código e teste do build local em Chromium 158 com toque emulado. Não houve alteração no aplicativo. iPad, Apple Pencil, Android e S Pen físicos ainda não foram testados.

## Resumo

Para dar aula no tablet, eu começaria por **corrigir a largura das barras**, **deixar uma saída da apresentação acessível por toque** e **separar caneta de dedo**. Não reescreveria o renderizador. A lousa já tem duas camadas de canvas, desenho ao vivo separado dos traços confirmados, índice espacial RBush, cache de `Path2D`, pressão da caneta, agrupamento de eventos quando disponível e gesto de pinça. O maior candidato a ganho de memória é a **prévia de fotos grandes**; para fluidez em lousas cheias, o candidato é o **redesenho durante pan e zoom**.

## Tablet: o que melhorar

### P0 · Corrigir o espaço de desenho e os controles cortados

**Reproduzido:** emulação de 768 × 1024 e 1024 × 768, DPR 2. O canvas ficou com aproximadamente 1263 e 1345 px CSS de largura, respectivamente, embora as larguras emuladas fossem 768 e 1024. Em 600 × 960, coube na largura, mas as três barras ocuparam 240 px da altura. O layout atual permite quebra de linha em alguns grupos só até 620 px; a largura mínima intrínseca dos filhos do grid e os grupos de ferramentas também precisam ser tratados. [CSS do app e das barras](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/styles.css#L31-L90) · [Breakpoints](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/styles.css#L535-L566).

**Implementação:** permitir que os filhos encolham na coluna da lousa, reorganizar os grupos conforme a largura disponível e pôr opções menos usadas em **Mais**. Manter caneta, borracha, mão, desfazer/refazer e navegação entre quadros acessíveis sem teclado. Oferecer escolha de lado para a barra. Usar alvos de pelo menos 44 × 44 px CSS nos controles principais como critério do projeto; vários botões já respeitam isso. Testar áreas seguras da tela quando o app ocupar a tela toda e não desabilitar o zoom geral da página para corrigir o layout.

**Aceite:** retrato, paisagem e tela dividida sem overflow horizontal; ferramentas básicas alcançáveis sem deslocar a tela; canvas não muda de escala inesperadamente ao abrir menus.

### P0 · Sair da apresentação sem mouse ou teclado

**Reproduzido:** entrei em **Apresentar** por toque emulado. Tocar e arrastar na borda de cima não revelou a barra. O código entra com a barra escondida, ignora movimentos de toque e oculta as barras normais. [Apresentação e controles](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/main.tsx#L500-L511) · [Movimento da borda](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/main.tsx#L1124-L1134) · [CSS](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/styles.css#L38-L57).

**Implementação:** deixar visível um botão discreto **Sair da apresentação**, sem depender de hover, e um botão para mostrar os demais controles. Preservar o atalho de teclado. Validar se laser e spotlight têm comportamento útil com toque, sem mostrar as barras nem alterar a lousa por engano.

**Aceite:** entrar, mostrar controles e sair usando só o dedo, inclusive em paisagem e no modo instalado, sem criar traço ao tocar nos botões.

### P0 · Caneta desenha; dedos navegam

**Confirmado no código:** o primeiro dedo usa a ferramenta ativa; ao chegar o segundo, o controlador cancela o gesto anterior e passa à pinça. Se já há um gesto de caneta, os novos toques são ignorados. No caminho inverso, se um toque já iniciou gesto, a entrada da caneta pode ser ignorada. Isso não garante rejeição de palma quando ela encosta primeiro. Pressão, captura de ponteiro e tratamento de cancelamento já existem. [Entrada e pressão](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/controller.ts#L764-L854) · [Pinça e finalização](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/controller.ts#L975-L1040).

**Implementação:** oferecer um modo opcional **Caneta escreve, dedo move**. Nesse modo, toque nunca inicia tinta/borracha; um dedo faz pan e dois fazem pan + zoom. Dar prioridade à caneta se ela encostar após um toque; não mover a câmera com a palma enquanto a caneta estiver escrevendo. Manter um modo **Desenhar com o dedo** para quem não tem caneta ativa. Não depender de botões de uma marca nem prometer rejeição de palma que o hardware não forneça.

**Aceite:** sem rabisco ou gesto travado em palma antes/depois da caneta, segundo/terceiro dedo, troca de orientação, `pointercancel` ou perda de captura; pinça ancora o ponto sob os dedos. Mouse, trackpad e atalhos continuam funcionando.

### P1 · Completar os fluxos de aula sem teclado

- **Edição:** oferecer ações explícitas para editar texto/equação/gráfico e concluir polígono, em vez de depender só de duplo clique ou atalhos. Colocar recorte, duplicação e exclusão no menu contextual da seleção. Aumentar a área de toque das alças sem aumentar o desenho visual. [Duplo clique](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/controller.ts#L1076-L1093) · [Menu Editar e Quadros](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/main.tsx#L1236-L1279).
- **PDF e fotos:** deixar navegação, enquadramento e exclusão da página atual fáceis de achar; manter **Desfazer**. No recorte, testar as alças com toque, confirmar/cancelar com o teclado virtual aberto e garantir que o original continue intacto. Para PDFs longos, considerar uma lista filtrada por arquivo e página atual antes de adicionar miniaturas.
- **Importar e salvar:** testar Fotos/Arquivos no iPad e o seletor do Android, exportação PDF/PNG, backup `.board`, restauração após alternar de app e uso offline depois de carregar a lousa. Já há salvamento local e opção de baixar cópia; não tratar isso como sincronização entre aparelhos. [Salvamento ao ocultar a página](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/main.tsx#L1142-L1157) · [Fallback de download](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/documents/files.ts#L135-L171).

## Desempenho: onde vale mexer

| Ordem | Evidência no código | Mudança sugerida e o que medir |
| --- | --- | --- |
| 1. Fotos | O limite de entrada é de 64 MiB do arquivo comprimido. A imagem é desenhada menor na lousa, mas o cache decodifica na resolução original e não tem limite de tamanho; libera os bitmaps no descarte. Uma foto 4000 × 3000 equivale a cerca de 46 MiB só em RGBA, sem contar outras cópias. [Importação e prévias](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/ui/assets.ts#L8-L65). | Preservar os bytes para exportação. Usar prévias dimensionadas, limitar pixels/conversões na importação conforme suporte e limitar o cache por bytes, descartando as menos usadas com `bitmap.close()`. Medir fotos sucessivas, incluindo abrir, recortar, aproximar e desfazer, sem regressão no PDF/PNG exportado. |
| 2. PDFs | A prévia já é preguiçosa, sequencial e tem cache de 160 MiB; cada raster usa borda de 2600 px por padrão. A fila não reprioriza as páginas após mudar a câmera. [Fila e cache](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/pdf/preview.ts#L27-L88) · [Resolução](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/pdf/runtime.ts#L31-L43). | Priorizar página visível/atual, descartar trabalho obsoleto e usar prévia menor no zoom baixo, promovendo a resolução quando necessário. Medir tempo até a primeira página e até a página atual ficar legível ao saltar no PDF; verificar memória e original intacto. |
| 3. Pan/zoom e DPR | A mudança na câmera invalida a camada confirmada, que limpa e redesenha todos os objetos visíveis. As duas camadas usam o DPR integral; mantendo o mesmo tamanho CSS, DPR 3 usa 2,25 vezes os pixels de DPR 2. [Câmera](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/controller.ts#L524-L542) · [Canvas e redraw](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/renderer.ts#L74-L132). | Primeiro medir após corrigir o layout. Se o custo de pixels dominar, testar teto opcional para a camada de fundo, sem reduzir a precisão das coordenadas nem alterar exportações. Se o custo dominar em cenas densas mesmo com DPR baixo, prototipar cache por blocos ou reutilização temporária do fundo durante gestos, com redesenho nítido no fim. |
| 4. Começo do traço | A caneta percorre a lista da cena para localizar instrumentos não-compasso na abertura de cada traço. [Início do gesto](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/src/canvas/controller.ts#L834-L852). | Se aparecer no perfil, manter lista de instrumentos atualizada por mudança de cena. Validar guia, transferência de pressão e escrita em PDF. Não mexer no salvamento incremental sem evidência de custo ou perda de dados. |

O [benchmark histórico](PERF.md) mede 10 mil traços. Em desktop, distribuídos, pan/zoom ficaram próximos de 60 FPS; todos visíveis, ficaram abaixo disso, mesmo com cache aquecido. **Isso não mede tablets nem garante a mesma velocidade na versão atual.** Não substituir Canvas 2D ou reestruturar a aplicação antes de confirmar o gargalo.

## Como validar antes de publicar

1. Fazer uma mudança pequena por vez. Rodar `pnpm test`, `pnpm build`, `pnpm test:browser` e `pnpm test:documents`; manter recorte e exclusão de página com desfazer/refazer após recarregar a lousa.
2. Adicionar casos automatizados em viewport de 768 × 1024, 1024 × 768 e 600 × 960 com toque habilitado: layout, apresentação, pan/pinça e sequência caneta/toque/cancelamento. Hoje o [teste de navegador](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/scripts/browser.mjs#L17-L63) usa viewport desktop e o [harness](https://github.com/Pedro-Lucas-Abreu/infinite_lousa/blob/ddfd73cca417ba91e6242a2a6739353357224693/scripts/chromium.mjs#L138-L152) usa `mobile: false`.
3. Fazer uma aula de 30 min em **Safari no iPad com Apple Pencil** e **Chrome no Android com caneta ativa** (se possível, testar o modelo que será usado primeiro). Cobrir palma, pincel fino, borracha, teclado virtual, arquivo grande, recorte, orientação, tela dividida, modo instalado, voltar após alternar de app e exportar. Emulação não valida latência física nem rejeição de palma.
4. Rodar `pnpm bench --hidpi` antes/depois e adicionar cenário com PDF de 30 páginas, 10 fotos grandes e escrita sobre o PDF. Registrar dispositivo, navegador, DPR, p95 do traço e dos intervalos de frame, tempo de primeira prévia e reaberturas/recarregamentos. Meta inicial de projeto: p95 do traço até 33 ms no cenário normal, sem perda de anotações ou alteração da qualidade de exportação. Medir estabilidade no dispositivo, não apenas FPS em desktop.

**Primeira entrega recomendada:** layout responsivo e saída da apresentação. **Segunda:** modo caneta/dedo e testes em hardware. **Terceira:** cache de fotos/PDF com medições. Cache por blocos só depois, se os dados justificarem.

Referências de implementação: [Pointer Events (W3C)](https://www.w3.org/TR/pointerevents3/) e [áreas seguras de tela (WebKit)](https://webkit.org/blog/7929/designing-websites-for-iphone-x/).
