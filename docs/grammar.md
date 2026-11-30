# Sketch grammar

Context-free grammar of the language. The parser (`source/compiler/parser.ts`)
has one function per rule.

```
program    := (varDecl | funcDecl | statement)* EOF
funcDecl   := 'void' IDENT '(' ')' block
varDecl    := type IDENT ('=' expr)? (',' IDENT ('=' expr)?)* ';'
type       := 'int' | 'float' | 'boolean' | 'color'
block      := '{' statement* '}'
statement  := varDecl | block | ifStmt | whileStmt | forStmt | simple ';' | ';'
simple     := IDENT '=' expr | call
ifStmt     := 'if' '(' expr ')' statement ('else' statement)?
whileStmt  := 'while' '(' expr ')' statement
forStmt    := 'for' '(' forInit? ';' expr? ';' assign? ')' statement
forInit    := type IDENT '=' expr | assign
assign     := IDENT '=' expr
expr       := and ('||' and)*
and        := equality ('&&' equality)*
equality   := relational (('=='|'!=') relational)*
relational := additive (('<'|'<='|'>'|'>=') additive)*
additive   := term (('+'|'-') term)*
term       := unary (('*'|'/'|'%') unary)*
unary      := ('-'|'!') unary | primary
primary    := INT_LIT | FLOAT_LIT | COLOR_LIT | 'true' | 'false'
            | IDENT | call | '(' expr ')'
call       := (IDENT | 'int' | 'float' | 'color') '(' (expr (',' expr)*)? ')'
```

- `int a, b;` becomes two declarations.
- A declaration cannot be the unbraced body of `if`, `while` or `for`.
- `else` binds to the nearest `if`.
