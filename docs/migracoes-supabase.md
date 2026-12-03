# Migrações do Supabase

O histórico em `supabase/migrations` deve corresponder às versões aplicadas no banco de cada ambiente. Crie alterações de esquema com a CLI e revise-as em pull request. Não edite nem renomeie uma migração já aplicada sem investigar todos os ambientes.

## Antes de publicar

1. Confirme o projeto vinculado e o ambiente; produção e homologação têm históricos independentes.
2. Execute `npx supabase migration list --linked` e `npx supabase db push --linked --dry-run`. Revise as migrações propostas.
3. Teste a cadeia em ambiente descartável e revise segurança, dados e compatibilidade. Nunca use `db reset --linked` em produção.
4. Versione a migração junto à alteração do aplicativo. Após a integração, confira os jobs de validação e migrações do GitHub Actions.

## Divergência de histórico

Se houver versão remota ausente no repositório, interrompa o deploy de esquema e compare os registros remotos, o SQL aplicado e os arquivos. Não execute `migration repair`, `--include-all` ou `db pull` apenas para silenciar erros: eles podem modificar o histórico ou aplicar alterações inesperadas. Faça backup e planeje a reconciliação por ambiente.

Em dezembro de 2026, as versões 20261102213552, 20261114233127, 20261117213244 e 20261117215751 foram recuperadas ou alinhadas aos registros de produção. A migração 20261117190000 foi aplicada após simulação e validação das colunas existentes. A reconciliação de produção não valida automaticamente a homologação.
