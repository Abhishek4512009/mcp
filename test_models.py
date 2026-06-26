import urllib.request
import json

models = [
    'meta/llama-3.3-70b-instruct',
    'meta/llama-3.1-70b-instruct',
    'meta/llama-3.1-8b-instruct',
    'nvidia/llama-3.1-nemotron-70b-instruct',
    'deepseek-ai/deepseek-v4-pro',
    'mistralai/mistral-large-2-instruct'
]

for model in models:
    payload = json.dumps({
        'model': model,
        'messages': [{'role': 'user', 'content': 'hi'}],
        'max_tokens': 10
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://integrate.api.nvidia.com/v1/chat/completions',
        data=payload,
        headers={
            'Authorization': 'Bearer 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',
            'Content-Type': 'application/json'
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as res:
            data = json.loads(res.read().decode())
            content = data['choices'][0]['message']['content'].strip()
            print(f'{model}: Success - {content}')
    except Exception as e:
        print(f'{model}: Failed - {e}')
