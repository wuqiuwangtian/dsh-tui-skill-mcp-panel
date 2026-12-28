# Source after npm publish (or when resuming). All three public reads share
# one deadline. Never retry publication or validation of a downloaded file.
registry_deadline=$((SECONDS + 600))

registry_download() {
  local url=$1 output=$2 remaining status delay timeout
  while (( SECONDS < registry_deadline )); do
    remaining=$((registry_deadline - SECONDS))
    (( remaining > 0 )) || break
    timeout=$((remaining < 30 ? remaining : 30))
    if status=$(curl --silent --show-error --connect-timeout 10 --max-time "$timeout" \
        --output "$output" --write-out '%{http_code}' "$url"); then
      case "$status" in
        200) return 0 ;;
        404|408|429|5??) ;;
        *) echo "Unexpected HTTP $status from $url" >&2; return 1 ;;
      esac
    else
      status=$?
      case "$status" in
        6|7|18|28|52|55|56|92) status="curl exit $status" ;;
        *) echo "curl failed ($status) for $url" >&2; return 1 ;;
      esac
    fi
    remaining=$((registry_deadline - SECONDS))
    (( remaining > 0 )) || break
    delay=$((remaining < 15 ? remaining : 15))
    echo "npm: $url ($status), retrying in ${delay}s (${remaining}s remaining)" >&2
    sleep "$delay"
  done
  echo "npm registry verification timed out after 10 minutes waiting for $url" >&2
  return 1
}
