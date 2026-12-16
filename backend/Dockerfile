# One image, two roles: `node app.js` (API) and `node worker.js` (scan worker).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN rm -rf test .env && chown -R node:node /app
USER node
EXPOSE 5000
CMD ["node", "app.js"]
