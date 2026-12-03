import { createApp } from './app';
import { config } from './config';

const app = createApp();

app.listen(config.port, () => {
  console.log(`Persynx Person B backend listening on http://localhost:${config.port}`);
  console.log(`Upload directory: ${config.uploadDir}`);
  console.log(
    `Person A integration: ${
      config.personAApiUrl ? config.personAApiUrl : 'Not configured (standalone mode)'
    }`
  );
});
