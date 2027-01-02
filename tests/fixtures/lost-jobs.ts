// Um script que cria tarefas e termina. Para lost-jobs.test.ts.
import { defineJob, jobs } from '@core/server/jobs'

const mail = defineJob({ name: 'aviso', run: async () => console.log('rodou') })
await mail.enqueue()
await mail.enqueue()
if (process.argv[2] === 'servidor') {
  jobs.start()
  await Bun.sleep(300)
  await jobs.stop(1000)
}
if (process.argv[2] === 'exit') process.exit(0)
