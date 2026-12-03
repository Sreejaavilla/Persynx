import { createApp } from './app';
import { config } from './config';

const app = createApp();

app.listen(config.port, () => {
  console.log(`Persynx parser & upload API listening on http://localhost:${config.port}`);
  console.log(`Upload directory: ${config.uploadDir}`);
});
