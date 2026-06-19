import { PPTAmaAnnotationGenerator } from '../infrastructure/parsing/PPTAmaAnnotationGenerator';

async function main(): Promise<void> {
  const filePath = process.argv[2];

  if (!filePath) {
    console.error('Usage: node generate-ama.js sample.pptx');
    process.exit(1);
  }

  const generator = new PPTAmaAnnotationGenerator();
  const annotations = await generator.generateFromFile(filePath);

  annotations.forEach((item) => {
    console.log(item.annotation);
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});