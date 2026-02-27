import express from "express";
import {
  createCategory,
  getCategories,
  deleteCategory,
  updateCategorySla,
} from "../controllers/categoryController.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/", authMiddleware, createCategory);
router.get("/", authMiddleware, getCategories);
router.delete("/:id", authMiddleware, deleteCategory);
router.put("/:id/sla", authMiddleware, updateCategorySla);

export default router;
