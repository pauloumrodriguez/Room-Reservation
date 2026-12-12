# syntax=docker/dockerfile:1

# Stage 1: every dependency, the Prisma Client and the compiled JavaScript.
FROM node:24-slim AS build
WORKDIR /app

# npm ci runs prisma generate at the end, which reads the schema, the Prisma config and
# tsconfig.json: without the last one the client would import its own files as .ts.
COPY package.json package-lock.json prisma.config.ts tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
RUN npm ci

COPY src ./src
RUN npm run build

# What only the build and the tests need leaves node_modules before it is copied. The
# Prisma CLI and TypeScript are optional peers of packages the API runs with, so they
# only leave when the optional packages go too.
RUN npm prune --omit=dev --omit=optional

# Stage 2: what runs. No compiler, no test, no source, and a user that owns no file.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

USER node

# The port comes from PORT: 3000 by default, and whatever Cloud Run asks for there.
CMD ["node", "dist/main.js"]
