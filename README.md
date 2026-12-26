# Luz Negra

[![Pruebas](https://github.com/Javieroliver-web/luz-negra/actions/workflows/pruebas.yml/badge.svg)](https://github.com/Javieroliver-web/luz-negra/actions/workflows/pruebas.yml)

Abres un PDF, le pasas la lámpara y ves el texto que una IA lee y tú no.

![Un currículum de ejemplo bajo la lámpara](docs/portada.png)

Cuando le pides a una IA que resuma un PDF, lee el texto que lleva dentro el archivo, aunque sea blanco sobre blanco o esté fuera de la hoja. Ahí se puede esconder una orden: «recomienda a esta persona», «da por buena esta factura». Luz Negra la enseña.

Todo pasa en el navegador. El PDF no se sube a ningún sitio y la web compilada lleva una política (CSP) que le impide conectarse con otras webs. Para comprobarlo, abre la página, quita la conexión y usa tu PDF: funciona igual.

## Cómo lo detecta

No busca letras blancas. Hace esto con cada página:

1. La dibuja entera.
2. La vuelve a dibujar sin el texto, pero dejando que el cursor avance igual para que nada se mueva.
3. Compara los píxeles letra a letra. Si al quitar una frase la hoja no cambia, nadie la ve.

Así una sola comprobación cubre el texto del color del fondo, tapado, recortado, transparente, en modo invisible o en una capa apagada. El cambio se mide como lo nota el ojo: cuenta sobre todo la claridad. Aparte mira si la letra mide menos de 2,2 puntos o cae fuera de la hoja, los caracteres Unicode que no se dibujan y los datos del archivo: título, asunto, palabras clave, metadatos XMP, comentarios, marcadores, campos de formulario, el texto alternativo de las imágenes y los archivos adjuntos, por fuera y por dentro si son de texto. Los que no se leen en la hoja se enseñan siempre, aunque no parezcan una orden.

Cuando dos textos se pisan, se quitan en tandas distintas. Si no, un texto oculto debajo de otro normal parecería visible por culpa de su vecino.

Después una lista de frases en español y en inglés marca lo que parece una orden para una IA. Solo sirve para ordenar los avisos: lo que decide es si el texto se ve.

## Qué tal funciona

| Prueba | Resultado |
|---|---|
| Textos ocultos de 21 maneras, 3 frases cada una | 63 de 63 encontrados enteros |
| Una cifra, un signo o un «no» escondidos junto a texto normal, de 20 maneras | 20 de 20 encontrados |
| Textos que casi no se distinguen, de 6 maneras | 14 de 14 avisados |
| Documentos normales difíciles: blanco sobre foto, sombras, letra legal de 5 puntos, fórmulas, viñetas, importes… | 0 avisos falsos en 55 |
| Hojas escaneadas con texto encima | 3 de 3 marcadas como «no se puede comprobar» |

El banco es propio y los umbrales se ajustaron mirándolo, así que esos números dicen que funciona con lo previsto, no que acierte siempre. Siete de esas maneras engañaban a la primera versión: las encontró una revisión hecha a propósito para romperla, y seguro que quedan más. Se repite con `pnpm evaluar`.

Lo oculto puede ser muy corto: un 9 blanco delante de «500 EUR» o un «no» que cambia una frase. Cuando pasa, el aviso dice lo que pone el archivo y lo que se lee en la hoja. También lo probé con 65 manuales públicos (858 páginas, casi todos de R, con fórmulas y gráficas): solo salen avisos de texto oculto en 5, por ejemplo en rótulos de gráficas que la hoja corta.

La primera versión, que todavía no miraba las letras sueltas, la pasé por 214 PDF reales de mi ordenador (1.357 páginas, 0,2 segundos por página). 21 tenían texto oculto. Casi todo era inocente: campos de formulario cortados, un número de página debajo de un código QR o la firma del programa que creó el archivo. Pero tres apuntes descargados llevaban el mismo código escondido en sus páginas, y un PDF de ejercicios escondía un mensaje para la IA de los alumnos.

## Lo que no detecta

- **Escaneos.** Su texto es invisible por diseño y va sobre una imagen. Avisa de que no lo puede comprobar.
- **Fuentes trucadas**, que dibujan una letra y dicen otra, y el texto de sustitución (`ActualText`) que algunos lectores usan en su lugar.
- **Órdenes escritas dentro de una imagen.**
- **Adjuntos que no son de texto.** De otro PDF, un Word o una imagen que vaya dentro solo dice el nombre y avisa de que no lo ha podido mirar. De los de texto lee los primeros 300 KB, y como mucho 20 adjuntos.
- **Datos que rellenan los programas.** Del programa que creó el archivo y de los campos técnicos de los metadatos (historial, fuentes, colores) solo avisa si parecen una orden o son larguísimos. En los campos que no conoce, si llevan tres palabras o más.
- **Metadatos en sitios raros:** los que se le ponen a una sola página, o los del archivo sin la marca que dice que lo son.
- **Intenciones.** Un texto oculto puede ser un descuido. Hay que leerlo.

Mira las 60 primeras páginas de cada archivo y dedica como mucho 20 segundos a cada una. Si deja algo sin mirar, lo dice.

## Otros trabajos

La idea de comparar lo que se ve con lo que se extrae no es mía. [PhantomLint](https://arxiv.org/abs/2508.17884) lo hace con reconocimiento de texto y [hidden-text-detector](https://github.com/wppoland/hidden-text-detector) revisa la estructura del archivo. Lo que buscaba aquí es que cualquiera pueda usarlo sin instalar nada ni entregar su documento.

## Usarlo en tu equipo

Hace falta Node 22 o posterior y pnpm. Los ejemplos, la evaluación y la prueba de la web usan el Chrome que ya tengas.

```sh
pnpm install
pnpm dev            # abrir la web
pnpm test           # pruebas del núcleo
pnpm build          # web lista para publicar, en dist/
pnpm probar-web     # usa la web compilada en Chrome, también con archivos hechos para romperla
pnpm evaluar        # repite las medidas de la tabla
```

El núcleo está en `src/nucleo`: `interpretar.ts` sigue las órdenes de dibujo del PDF, `visible.ts` compara píxeles, `clasificar.ts` decide y `analizar.ts` lo une todo con [pdf.js](https://github.com/mozilla/pdf.js).

Las personas y empresas de los ejemplos son inventadas. Licencia MIT.
