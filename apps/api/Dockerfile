FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run db:generate --workspace=@zeal/api
RUN npm run build --workspace=@zeal/api
ENV NODE_ENV=production
EXPOSE 8001
CMD ["npm", "run", "start", "--workspace=@zeal/api"]
