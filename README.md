# Learning BJJ

App web para estudar golpes de Jiu-Jitsu com animações 3D. Interface em PT-BR, código em inglês.

## Rodar

```
npm install
npm run dev
```

`npm test` roda os testes e `npm run build` gera a versão de produção.

Os textos ficam em `src/i18n/pt-BR.json`. A lista de golpes fica em `src/catalog` e as animações em `src/animation`.

## Próximos passos

- Registro de treinos
- Painel de frequência
- Login e banco de dados com Supabase

## Editor de poses

Na animação, toque em "Editar poses". "Salvar" grava em `src/animation/upa.json` quando o app roda com `npm run dev` (na versão publicada, fica só no navegador). "Exportar arquivo" baixa um `upa.json` que pode substituir `src/animation/upa.json`.
