#!/bin/bash
# Run every plugin check, Rust test suite, and marketplace validation in one pass.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.cargo/bin:$PATH"

echo "=== marketplace validate ==="
claude plugin validate "$D"

for p in ticket-settle usage-line skill-watch ticketboard; do
  echo "=== plugin: $p ==="
  "$D/plugins/$p/check.sh"
done

echo "=== rust: ticketboard ==="
cargo test -q --manifest-path "$D/crates/ticketboard/Cargo.toml"

echo "ALL CHECKS PASSED"
