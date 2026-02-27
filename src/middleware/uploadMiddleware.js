import multer from "multer";
import path from "path";
import fs from "fs";
import os from "os";

// Ensure uploads directory exists
const uploadDir = path.join(os.tmpdir(), "uploads"); // Use temporary directory for Vercel

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configure Storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(
      null,
      file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname),
    );
  },
});

// File Filter
const fileFilter = (req, file, cb) => {
  return cb(null, true);
};

// Initialize Multer
const upload = multer({
  storage: storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB limit
  fileFilter: fileFilter,
});

export default upload;
