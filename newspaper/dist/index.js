// server/index.ts
import express2 from "express";

// server/routes.ts
import { createServer } from "http";

// server/storage.ts
import { randomUUID } from "crypto";
var MemStorage = class {
  users;
  newsArticles;
  constructor() {
    this.users = /* @__PURE__ */ new Map();
    this.newsArticles = /* @__PURE__ */ new Map();
  }
  async getUser(id) {
    return this.users.get(id);
  }
  async getUserByUsername(username) {
    return Array.from(this.users.values()).find(
      (user) => user.username === username
    );
  }
  async createUser(insertUser) {
    const id = randomUUID();
    const user = { ...insertUser, id };
    this.users.set(id, user);
    return user;
  }
  async createNewsArticle(insertArticle) {
    const id = randomUUID();
    const article = {
      ...insertArticle,
      id,
      createdAt: /* @__PURE__ */ new Date(),
      imageUrl: insertArticle.imageUrl || null,
      imageName: insertArticle.imageName || null
    };
    this.newsArticles.set(id, article);
    return article;
  }
  async getNewsArticle(id) {
    return this.newsArticles.get(id);
  }
};
var storage = new MemStorage();

// shared/schema.ts
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
var users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull()
});
var newsArticles = pgTable("news_articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  author: text("author").notNull(),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull(),
  body: text("body").notNull(),
  imageUrl: text("image_url"),
  imageName: text("image_name"),
  createdAt: timestamp("created_at").defaultNow().notNull()
});
var insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true
});
var insertNewsArticleSchema = createInsertSchema(newsArticles).pick({
  author: true,
  title: true,
  subtitle: true,
  body: true,
  imageUrl: true,
  imageName: true
}).extend({
  author: z.string().min(1, "El autor es requerido"),
  title: z.string().min(1, "El titular es requerido"),
  subtitle: z.string().min(1, "La bajada es requerida"),
  body: z.string().min(100, "El cuerpo debe tener al menos 100 caracteres"),
  imageUrl: z.string().optional(),
  imageName: z.string().optional()
});

// server/routes.ts
import multer from "multer";
import path from "path";
import fs from "fs/promises";
import PDFDocument from "pdfkit";
var upload = multer({
  storage: multer.diskStorage({
    destination: async (req, file, cb) => {
      const uploadDir = path.join(process.cwd(), "uploads");
      try {
        await fs.mkdir(uploadDir, { recursive: true });
      } catch (error) {
      }
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      cb(null, file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname));
    }
  }),
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error("Solo se permiten im\xE1genes (PNG, JPG, JPEG, GIF, WebP)"));
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024
    // 5MB limit
  }
});
async function registerRoutes(app2) {
  app2.post("/api/upload-image", upload.single("image"), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No se proporcion\xF3 ninguna imagen" });
      }
      const imageUrl = `/uploads/${req.file.filename}`;
      res.json({
        imageUrl,
        imageName: req.file.originalname,
        message: "Imagen subida exitosamente"
      });
    } catch (error) {
      console.error("Error uploading image:", error);
      res.status(500).json({ message: "Error al subir la imagen" });
    }
  });
  app2.use("/uploads", async (req, res, next) => {
    try {
      const filePath = path.join(process.cwd(), "uploads", req.path);
      await fs.access(filePath);
      res.sendFile(filePath);
    } catch {
      res.status(404).json({ message: "Imagen no encontrada" });
    }
  });
  app2.post("/api/generate-pdf", async (req, res) => {
    try {
      const validatedData = insertNewsArticleSchema.parse(req.body);
      const doc = new PDFDocument({ margin: 50 });
      const filename = `noticia-${Date.now()}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      doc.pipe(res);
      doc.fontSize(24).font("Times-Bold").text(validatedData.title, { align: "center" });
      doc.moveDown(0.5);
      doc.fontSize(16).font("Times-Italic").text(validatedData.subtitle, { align: "center" });
      doc.moveDown(0.5);
      doc.fontSize(12).font("Times-Roman");
      const authorDateY = doc.y;
      doc.text(`Por: ${validatedData.author}`, 50, authorDateY, { align: "left" });
      doc.text(`Fecha: ${(/* @__PURE__ */ new Date()).toLocaleDateString("es-ES", {
        year: "numeric",
        month: "long",
        day: "numeric"
      })}`, 50, authorDateY, { align: "right" });
      doc.moveDown(1);
      doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(1);
      if (validatedData.imageUrl) {
        try {
          const imagePath = path.join(process.cwd(), "uploads", path.basename(validatedData.imageUrl));
          await fs.access(imagePath);
          const imageX = 50;
          const imageY = doc.y;
          const imageWidth = 495;
          const imageHeight = 250;
          doc.image(imagePath, imageX, imageY, {
            fit: [imageWidth, imageHeight],
            align: "center",
            valign: "center"
          });
          doc.y = imageY + imageHeight + 20;
          doc.moveDown(0.5);
        } catch (imageError) {
          console.warn("Could not add image to PDF:", imageError);
        }
      }
      doc.fontSize(13.5).font("Times-Roman").text(validatedData.body, {
        align: "justify",
        lineGap: 4
      });
      doc.end();
      await storage.createNewsArticle(validatedData);
    } catch (error) {
      console.error("Error generating PDF:", error);
      if (error instanceof Error) {
        res.status(400).json({ message: error.message });
      } else {
        res.status(500).json({ message: "Error interno del servidor" });
      }
    }
  });
  const httpServer = createServer(app2);
  return httpServer;
}

// server/vite.ts
import express from "express";
import fs2 from "fs";
import path3 from "path";
import { createServer as createViteServer, createLogger } from "vite";

// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path2 from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
var vite_config_default = defineConfig({
  plugins: [
    react(),
    runtimeErrorOverlay(),
    ...process.env.NODE_ENV !== "production" && process.env.REPL_ID !== void 0 ? [
      await import("@replit/vite-plugin-cartographer").then(
        (m) => m.cartographer()
      )
    ] : []
  ],
  resolve: {
    alias: {
      "@": path2.resolve(import.meta.dirname, "client", "src"),
      "@shared": path2.resolve(import.meta.dirname, "shared"),
      "@assets": path2.resolve(import.meta.dirname, "attached_assets")
    }
  },
  root: path2.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path2.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"]
    }
  }
});

// server/vite.ts
import { nanoid } from "nanoid";
var viteLogger = createLogger();
function log(message, source = "express") {
  const formattedTime = (/* @__PURE__ */ new Date()).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });
  console.log(`${formattedTime} [${source}] ${message}`);
}
async function setupVite(app2, server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true
  };
  const vite = await createViteServer({
    ...vite_config_default,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      }
    },
    server: serverOptions,
    appType: "custom"
  });
  app2.use(vite.middlewares);
  app2.use("*", async (req, res, next) => {
    const url = req.originalUrl;
    try {
      const clientTemplate = path3.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html"
      );
      let template = await fs2.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e);
      next(e);
    }
  });
}
function serveStatic(app2) {
  const distPath = path3.resolve(import.meta.dirname, "public");
  if (!fs2.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }
  app2.use(express.static(distPath));
  app2.use("*", (_req, res) => {
    res.sendFile(path3.resolve(distPath, "index.html"));
  });
}

// server/index.ts
var app = express2();
app.use(express2.json());
app.use(express2.urlencoded({ extended: false }));
app.use((req, res, next) => {
  const start = Date.now();
  const path4 = req.path;
  let capturedJsonResponse = void 0;
  const originalResJson = res.json;
  res.json = function(bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path4.startsWith("/api")) {
      let logLine = `${req.method} ${path4} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }
      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "\u2026";
      }
      log(logLine);
    }
  });
  next();
});
(async () => {
  const server = await registerRoutes(app);
  app.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    res.status(status).json({ message });
    throw err;
  });
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }
  const port = parseInt(process.env.PORT || "5000", 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true
  }, () => {
    log(`serving on port ${port}`);
  });
})();
