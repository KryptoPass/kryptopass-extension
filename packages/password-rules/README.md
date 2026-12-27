# @kryptopass/password-rules

`rulesOf(marks, declared)` junta lo que la segunda cabeza de Zap marcó en los textos de
alrededor de una contraseña nueva con lo que declara su campo, y lo escribe en el
formato de `passwordrules`, que es el que entiende el generador de KryptoPass.

| Entra | De dónde sale |
|---|---|
| `marks` | `Zap.marks`, con su confianza de 0 a 1 |
| `declared` | `minlength`, `maxlength` y `passwordrules` del campo |

| Sale | Qué es |
|---|---|
| `text` | Las reglas; vacío si no se sabe nada |
| `excluded` | Caracteres que hay que quitar además |
| `accents` | Si entra la ñ: `yes`, `no` o `unknown` |
| `confidence` | La más baja de lo leído |

El modelo solo marca palabras. Aquí se decide qué significan juntas:

- **Ante dos lecturas, la que entra en las dos.** «Letras y números» pide ambos.
- Si el mismo número sale como «máximo» y como «menos de», es el máximo.
- Manda el límite de longitud más estricto. Si el máximo queda por debajo del mínimo,
  uno se leyó mal y se queda el más seguro.
- «Solo letras y números», o «letras latinas y números», cierran la lista. Sin eso,
  también entran los símbolos.
- Si el sitio da su lista de símbolos, entra uno de ellos y ningún otro. De las letras no dice nada.
- Lo que declara `passwordrules` gana a los textos: lo escribió el sitio para un generador.
- Que no se sepa si admite acentos no es un no: se respeta el perfil de la persona.
