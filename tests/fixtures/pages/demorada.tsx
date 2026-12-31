export const title = 'Demorada'

export default async function SlowToOpen() {
  await new Promise((resolve) => setTimeout(resolve, 1500))
  return <h1>Demorada</h1>
}
