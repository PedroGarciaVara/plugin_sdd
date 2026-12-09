import * as vscode from 'vscode';

export async function generateTextFromModel(
  model: vscode.LanguageModelChat,
  prompt: string,
  token: vscode.CancellationToken,
): Promise<string> {
  const response = await model.sendRequest(
    [vscode.LanguageModelChatMessage.User(prompt)],
    {
      justification: 'Generate a single name for the SDD test harness.',
    },
    token,
  );

  let output = '';
  for await (const chunk of response.text) {
    output += chunk;
  }

  return output;
}
