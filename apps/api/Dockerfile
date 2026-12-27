# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM node:22-slim
RUN npm install -g pnpm@9.0.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/sdk packages/sdk
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --prod --filter "@dex/api..."
ENV NODE_ENV=production
USER node
WORKDIR /app/apps/api
EXPOSE 8787
HEALTHCHECK --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/main.ts"]
