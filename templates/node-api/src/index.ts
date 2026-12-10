import { APP_NAME, createAppServer } from './server.ts';

const port = Number(process.env.PORT ?? 3000);

createAppServer().listen(port, () => {
  console.log(`${APP_NAME} listening on http://localhost:${port}`);
});
