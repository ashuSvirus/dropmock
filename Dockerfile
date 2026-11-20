FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
# tsx is a devDependency and is the runtime for `npm start`.
RUN npm ci --include=dev

COPY tsconfig.json ./
COPY src ./src
COPY public ./public

RUN chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=4310
ENV HOST=0.0.0.0

EXPOSE 4310

USER node

CMD ["npm", "start"]
