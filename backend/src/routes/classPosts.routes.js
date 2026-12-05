"use strict";
const router = require("express").Router({mergeParams: true});
const c = require("../controllers/classPosts.controller");
// Router cha class.routes.js đã xác thực JWT trước khi mount router này.
router.get("/", c.listPosts);
router.get("/available-documents", c.availableDocuments);
router.post("/", c.createPost);
router.get("/:postId", c.getPost);
router.patch("/:postId", c.updatePost);
router.delete("/:postId", c.deletePost);
router.get("/:postId/comments", c.listComments);
router.post("/:postId/comments", c.createComment);
router.patch("/:postId/comments/:commentId", c.updateComment);
router.delete("/:postId/comments/:commentId", c.deleteComment);
module.exports = router;
