# Learning BJJ

App web para estudar golpes de Jiu-Jitsu com dois bonecos 3D. Interface em PT-BR, código em inglês.

O primeiro golpe animado é a **saída de montada com upa**. Os outros golpes da lista aparecem como "Em breve".

## O que já faz

- Lista de golpes por categoria, com busca
- Endereço próprio para cada golpe (ex.: `#/golpes/upa`)
- Animação em tela quase cheia, com câmera livre e explicação de cada fase
- Editor de poses para corrigir posições direto no navegador

## Rodar

Precisa do Node.js 22 ou mais novo.

```
npm install
npm run dev
```

Depois abra <http://localhost:5173>.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm test` | Testes |
| `npm run build` | Versão de produção em `dist/` |
| `npm run preview` | Abre a versão de produção |

## Editor de poses

Na animação, toque em **Editar poses**.

- Arraste um ponto (azul claro: você; laranja: oponente) ou use as setas e os anéis de rotação
- Ajuste punhos, tornozelos, pé vivo ou morto e o lado da pegada
- **+ Intermediária** cria uma pose entre duas fases (1.1, 1.2…)
- **Copiar a pose anterior** evita reposicionar tudo de novo
- **▶ Ver até a próxima** repete a passagem em loop

**Salvar** grava em `src/animation/upa.json` com `npm run dev`; na versão publicada, fica só no navegador. **Exportar arquivo** baixa um `upa.json` para substituir o do projeto.

## Organização

| Pasta | Conteúdo |
| --- | --- |
| `src/catalog` | Lista de golpes e rotas |
| `src/animation` | Poses, bonecos, cenário e editor |
| `src/i18n` | Textos da interface (`pt-BR.json`) |

Feito com React, TypeScript, Vite e three.js.

## Limitações conhecidas

- Um teste de anatomia falha: um cotovelo na pose salva passa 0,1° do limite de 145°
- O teste anatômico da ponte e do rolamento ainda não foi escrito
- O kimono não tem simulação de tecido
- As primeiras vezes que o golpe roda podem engasgar um pouco, enquanto as mangas são geradas

## Próximos passos

- Animar os demais golpes
- Registro de treinos e painel de frequência
- Login e banco de dados com Supabase
