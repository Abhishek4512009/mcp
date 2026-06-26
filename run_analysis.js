const fs = require('fs');
const path = require('path');
const https = require('https');

const API_KEY = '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';
const PROJECT_DIR = 'C:/Users/kanna/web-stream';
const OUTPUT_FILE = 'C:/Users/kanna/web-stream-analysis.md';

const FILES_TO_READ = [
  'package.json',
  'src/App.jsx',
  'src/main.jsx',
  'src/api/englishApi.js',
  'src/api/tamilApi.js',
  'src/context/AppContext.jsx',
  'src/pages/Home.jsx',
  'src/pages/EnglishPortal.jsx',
  'src/components/Sidebar.jsx'
];

function callNvidiaNim(model, systemPrompt, promptContent) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      model: model || 'meta/llama-3.3-70b-instruct',
      messages: [
        { role: 'system', content: systemPrompt || 'You are a helpful coding assistant.' },
        { role: 'user', content: promptContent }
      ],
      temperature: 0.2,
      max_tokens: 4096
    });

    const options = {
      hostname: 'integrate.api.nvidia.com',
      port: 443,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const parsed = JSON.parse(data);
            const responseText = parsed.choices[0].message.content;
            resolve(responseText);
          } catch (e) {
            reject(new Error(`Failed to parse response: ${e.message}. Raw response: ${data}`));
          }
        } else {
          reject(new Error(`NIM API returned status ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });

    req.write(payload);
    req.end();
  });
}

async function run() {
  console.log('Starting project analysis using meta/llama-3.3-70b-instruct...');
  let promptContent = 'Please analyze the following project codebase and generate a comprehensive technical report.\n\n';
  
  for (const relPath of FILES_TO_READ) {
    const fullPath = path.join(PROJECT_DIR, relPath);
    try {
      if (fs.existsSync(fullPath)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        promptContent += `\n\n=== File: ${relPath} ===\n${content}\n=== End of File ===\n`;
        console.log(`Read file: ${relPath}`);
      } else {
        console.log(`Skipped (does not exist): ${relPath}`);
      }
    } catch (e) {
      console.error(`Error reading ${relPath}: ${e.message}`);
    }
  }

  promptContent += `
Please structure your report as follows:
1. **Overview**: General description of the app, target audience, and primary functionality.
2. **Tech Stack & Configuration**: Key dependencies, build tools, styling framework, and linting.
3. **Application Entry & Architecture**: How the app initializes and routes requests.
4. **State Management & Data Flow**: Explaining AppContext and how APIs (English & Tamil) are integrated and queried.
5. **Key Components**: sidebar, portals, carousel, watch page, search. Explain their design.
6. **Code Review & Recommendations**: Strengths, weaknesses, suggestions for performance, security, SEO, or UX improvements.
`;

  try {
    console.log('Sending prompt to NVIDIA NIM API (meta/llama-3.3-70b-instruct)...');
    const result = await callNvidiaNim(
      'meta/llama-3.3-70b-instruct',
      'You are a senior software architect specializing in React web applications. Provide a detailed, highly technical and polished architectural report.',
      promptContent
    );
    
    fs.writeFileSync(OUTPUT_FILE, result, 'utf8');
    console.log(`Analysis complete! Output written to: ${OUTPUT_FILE}`);
  } catch (e) {
    console.error(`Analysis failed: ${e.message}`);
  }
}

run();
