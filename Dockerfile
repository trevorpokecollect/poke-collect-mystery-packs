FROM node:22-alpine
# ffmpeg makes the light phone copies of slab 360° videos (app/site/slabs/lite.server.ts)
RUN apk add --no-cache openssl ffmpeg

EXPOSE 3000

WORKDIR /app

COPY package.json package-lock.json* ./

# Dev dependencies are needed for the build, then pruned.
RUN npm ci && npm cache clean --force

COPY . .

RUN npx prisma generate && npm run build && npm prune --omit=dev

ENV NODE_ENV=production

# Applies pending migrations, then starts the server.
CMD ["npm", "run", "docker-start"]
