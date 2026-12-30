# Le serveur et l'app, sans rien à installer. La version de Node est celle des tests.
FROM node:26-alpine
WORKDIR /code
COPY package.json ./
COPY server ./server
COPY app ./app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
USER 568:568
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/main.js"]
