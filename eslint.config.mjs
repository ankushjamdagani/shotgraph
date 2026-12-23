import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  {
    files: ['client/src/**/*.{ts,tsx}', 'server/{src,test}/**/*.ts', '{scripts,e2e}/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-debugger': 'error',
    },
  },
  {
    files: ['client/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Font sizes in the Linear sections come from the scale in client/DESIGN.md.
    files: [
      'client/src/components/{writing,treatment}/**/*.{ts,tsx}',
      // Shared with Nodes, and shown in Linear.
      'client/src/components/ai/AiActionButton.tsx',
      'client/src/components/assets/AssetLibraryDrawer.tsx',
      'client/src/components/assets/AssetStudioModal.tsx',
      'client/src/components/assets/CharacterVoiceSection.tsx',
      'client/src/components/canvas/graph/PrevisViewport3D.tsx',
      'client/src/components/canvas/hud/ChipListEditor.tsx',
      'client/src/components/canvas/hud/ComfyGenerationPanel.tsx',
      'client/src/components/canvas/hud/LightRigEditor.tsx',
      'client/src/components/canvas/hud/LookShiftSection.tsx',
      'client/src/components/canvas/hud/SceneRemovalDialog.tsx',
      'client/src/components/canvas/hud/SceneSoundSection.tsx',
      'client/src/components/canvas/hud/ShotFloatingHud.tsx',
      'client/src/components/canvas/hud/ShotFramesPanel.tsx',
      'client/src/components/canvas/hud/ShotGenerationReview.tsx',
      'client/src/components/canvas/hud/StyleConflictDialog.tsx',
      'client/src/components/project/ProjectNameMenu.tsx',
      'client/src/components/project/WorkspaceHeader.tsx',
      'client/src/components/ui/alert-dialog.tsx',
      'client/src/components/ui/dialog.tsx',
      'client/src/components/ui/generation-feedback.tsx',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...['Literal[value=', 'TemplateElement[value.raw='].map((node) => ({
        selector: `${node}/(^|[\\s:])text-(\\[(length:|[\\d.])|(base|lg|\\d?xl)(\\s|$))/]`,
        message: 'Use a size from client/DESIGN.md: text-film, text-section, text-heading, text-writing, text-sm or text-xs.',
      }))],
    },
  },
];
