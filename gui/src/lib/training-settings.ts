const TRAINING_SETTINGS_URLS: Record<string, string> = {
  anthropic: 'https://claude.ai/settings/data-privacy-controls',
  'openai-codex': 'https://chatgpt.com/#settings/DataControls',
  openai: 'https://platform.openai.com/settings/organization/data-controls',
  google: 'https://myactivity.google.com/product/gemini',
  mistral: 'https://admin.mistral.ai/plateforme/privacy',
}

function trainingSettingsUrl(provider: string): string | undefined {
  return TRAINING_SETTINGS_URLS[provider]
}

export { trainingSettingsUrl }
