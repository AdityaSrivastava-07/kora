# Kora Local Runtime Data

This directory holds your **local-only** runtime state created automatically when Kora runs from source:

- `kora.db` (`kora.db-wal`, `kora.db-shm`): SQLite database storing chats, messages, FTS5 search indexes, settings, cross-chat memories, MCP server configs, and hybrid RAG document chunks/vectors (`sqlite-vec`).
- `training_data.jsonl` & `training_index.json`: Curated conversation turns saved via the Thumbs Up button for local LoRA fine-tuning.

> **Privacy note:** All runtime database and training files in `data/` are excluded via `.gitignore` and never tracked in Git. If you install a pre-built release (`Kora.app`), your runtime data is stored in `~/.kora/data` (or `KORA_DATA_DIR`).

See [`training_data.example.jsonl`](./training_data.example.jsonl) for the exact chat JSONL schema used for `mlx-lm` exports.
