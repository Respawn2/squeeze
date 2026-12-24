<script lang="ts">
  import type { Snippet } from 'svelte';
  let { cls = '', children }: { cls?: string; children: Snippet } = $props();
</script>

<div class="glass {cls}">
  <div class="glass-inner">{@render children()}</div>
</div>
