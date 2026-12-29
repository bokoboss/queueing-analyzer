import { createServer } from 'vite'
import { writeFile } from 'node:fs/promises'
import { z } from 'zod'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
})
try {
  const { projectSchema } = await server.ssrLoadModule('/src/domain.ts')
  const schema = z.toJSONSchema(projectSchema, { io: 'input', reused: 'ref' })
  schema.title = 'Queueing Analyzer project v2'
  schema.description =
    'Structural input validation. Apply the application Zod refinements to check IDs, units, time coverage, geometry and distribution constraints.'
  await writeFile('docs/project-v2.schema.json', JSON.stringify(schema, null, 2) + '\n')
} finally {
  await server.close()
}
