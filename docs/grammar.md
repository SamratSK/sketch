# Sketch grammar

Context-free grammar of the language. The parser (`source/compiler/parser/parser.ts`)
has one function per rule. `x*` means repeated, `x?` optional.

## Program and declarations

```
program    := (classDecl | funcDecl | declStmt | statement)* EOF
classDecl  := 'class' IDENT ('extends' IDENT)? '{' member* '}'
member     := modifier* (constructor | funcDecl | declStmt)
constructor:= IDENT params block                      // IDENT is the class name
funcDecl   := type IDENT params block
params     := '(' (param (',' param)*)? ')'
param      := 'final'? type IDENT
declStmt   := 'final'? varDecl ';'
varDecl    := type IDENT ('=' init)? (',' IDENT ('=' init)?)*
init       := expr | arrayLit
arrayLit   := '{' (init (',' init)* ','?)? '}'
modifier   := 'static' | 'final' | 'public' | 'private' | 'protected'
```

## Types

```
type       := baseType typeArgs? ('[' ']')*
baseType   := 'boolean' | 'byte' | 'char' | 'color' | 'int' | 'float' | 'double' | 'void' | IDENT
typeArgs   := '<' (type (',' type)*)? '>'
```

## Statements

```
block      := '{' (declStmt | statement)* '}'
statement  := block | ifStmt | whileStmt | forStmt | switchStmt
            | 'return' expr? ';' | 'break' ';' | 'continue' ';' | simple ';' | ';'
simple     := expr (assignOp expr)?        // without assignOp: a call, ++, -- or new
assignOp   := '=' | '+=' | '-=' | '*=' | '/=' | '%=' | '&=' | '|=' | '^=' | '<<=' | '>>=' | '>>>='
ifStmt     := 'if' '(' expr ')' statement ('else' statement)?
whileStmt  := 'while' '(' expr ')' statement
forStmt    := 'for' '(' forInit? ';' expr? ';' simpleList? ')' statement
            | 'for' '(' type IDENT ':' expr ')' statement
forInit    := 'final'? varDecl | simpleList
simpleList := simple (',' simple)*
switchStmt := 'switch' '(' expr ')' '{' caseGroup* '}'
caseGroup  := (('case' expr | 'default') ':')+ (declStmt | statement)*
```

## Expressions (loosest binding first)

```
expr       := binary ('?' expr ':' expr)?
binary     := or
or         := and ('||' and)*
and        := bitOr ('&&' bitOr)*
bitOr      := bitXor ('|' bitXor)*
bitXor     := bitAnd ('^' bitAnd)*
bitAnd     := equality ('&' equality)*
equality   := relational (('=='|'!=') relational)*
relational := shift (('<'|'<='|'>'|'>=') shift)*
shift      := additive (('<<'|'>>'|'>>>') additive)*
additive   := term (('+'|'-') term)*
term       := unary (('*'|'/'|'%') unary)*
unary      := ('-'|'+'|'!'|'~'|'++'|'--') unary
            | '(' primitiveType ')' unary          // cast
            | postfix
postfix    := primary ('[' expr ']' | '.' IDENT args? | '++' | '--')*
primary    := INT_LIT | FLOAT_LIT | COLOR_LIT | CHAR_LIT | STRING_LIT
            | 'true' | 'false' | 'null' | 'this' | 'super'
            | IDENT | callee args | creation | '(' expr ')'
callee     := IDENT | primitiveType | 'super'
args       := '(' (expr (',' expr)*)? ')'
creation   := 'new' baseType typeArgs? args
            | 'new' baseType typeArgs? ('[' expr ']')+ ('[' ']')*
            | 'new' baseType typeArgs? ('[' ']')+ arrayLit
```

## Rules outside the grammar

- `else` binds to the nearest `if`.
- A declaration cannot be the unbraced body of `if`, `while` or `for`.
- A statement starting `Type name` is a declaration.
